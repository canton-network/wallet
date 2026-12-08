// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { fixture, waitUntil } from '@open-wc/testing-helpers'
import { html } from 'lit'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const {
    mockRedirectToIntendedOrDefault,
    mockAddUserSession,
    mockAccessTokenSet,
    mockExpirationDateSet,
    mockNetworkIdSet,
    mockHandleErrorToast,
    mockSetLocationHref,
    mockCreateUserClient,
    mockGetLedgerScopesSupport,
} = vi.hoisted(() => ({
    mockCreateUserClient: vi.fn(),
    mockGetLedgerScopesSupport: vi.fn(),
    mockSetLocationHref: vi.fn(),
    mockRedirectToIntendedOrDefault: vi.fn(),
    mockAddUserSession: vi.fn().mockResolvedValue(undefined),
    mockAccessTokenSet: vi.fn(),
    mockExpirationDateSet: vi.fn(),
    mockNetworkIdSet: vi.fn(),
    mockHandleErrorToast: vi.fn(),
}))

vi.mock('../index.ts', () => ({
    redirectToIntendedOrDefault: mockRedirectToIntendedOrDefault,
    addUserSession: mockAddUserSession,
}))
vi.mock('../navigation.ts', () => ({ setLocationHref: mockSetLocationHref }))
vi.mock('../rpc-client.ts', () => ({ createUserClient: mockCreateUserClient }))
vi.mock('../state-manager.ts', () => ({
    stateManager: {
        accessToken: { set: mockAccessTokenSet },
        expirationDate: { set: mockExpirationDateSet },
        networkId: { set: mockNetworkIdSet },
        currentOrigin: { get: vi.fn(), set: vi.fn(), clear: vi.fn() },
    },
}))
vi.mock('@canton-network/core-wallet-ui-components', async (importOriginal) => {
    const actual =
        await importOriginal<
            typeof import('@canton-network/core-wallet-ui-components')
        >()
    return { ...actual, handleErrorToast: mockHandleErrorToast }
})

import {
    ScopeReviewApproveEvent,
    ScopeReviewDenyEvent,
} from '@canton-network/core-wallet-ui-components'

import './index.ts'
import type { LoginCallback } from './index.ts'

const oauthState = {
    configUrl: 'https://idp.example/.well-known/openid-configuration',
    clientId: 'client-id',
    audience: 'audience',
    stateId: 'state-123',
}

function setCallbackUrl(code?: string, state?: Record<string, unknown>) {
    const params = new URLSearchParams()
    if (code) params.set('code', code)
    if (state) params.set('state', btoa(JSON.stringify(state)))
    history.replaceState({}, '', `?${params.toString()}`)
}

function tokenWithExpiry(exp?: number, claims: Record<string, unknown> = {}) {
    const payload = {
        exp: exp ?? Math.floor(Date.now() / 1000) + 3600,
        ...claims,
    }
    const base64Url = btoa(JSON.stringify(payload))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '')
    return (
        'eyJ0eXAiOiJKV1QiLCJraWQiOiJrZXlfaWQiLCJhbGciOiJSUzI1NiJ9.' +
        base64Url +
        '.sig'
    )
}

function stubOAuthFetch(accessToken?: string) {
    vi.stubGlobal(
        'fetch',
        vi.fn(async (input: string | URL) => {
            const url = new URL(input).href
            if (url === oauthState.configUrl) {
                return new Response(
                    JSON.stringify({
                        token_endpoint: 'https://idp.example/token',
                    }),
                    { status: 200 }
                )
            }
            if (url === 'https://idp.example/token') {
                return new Response(
                    JSON.stringify(
                        accessToken ? { access_token: accessToken } : {}
                    ),
                    { status: 200 }
                )
            }
            return new Response('{}', { status: 404 })
        })
    )
}

function expectNoAuthSideEffects() {
    expect(mockAccessTokenSet).not.toHaveBeenCalled()
    expect(mockExpirationDateSet).not.toHaveBeenCalled()
    expect(mockAddUserSession).not.toHaveBeenCalled()
    expect(mockRedirectToIntendedOrDefault).not.toHaveBeenCalled()
}

async function expectRecoverableError(el: LoginCallback) {
    await waitUntil(() => mockHandleErrorToast.mock.calls.length > 0)
    await el.updateComplete

    expect(el.shadowRoot?.querySelector('wg-loading-state')).toBeNull()

    const errorPage = el.shadowRoot?.querySelector('wg-error-page') as
        | (HTMLElement & {
              title: string
              message: string
              backHref: string
          })
        | null

    expect(errorPage?.title).toBe('Login failed')
    expect(errorPage?.message).toBe(
        'We could not complete your login. Return to network selection and try again.'
    )
    expect(errorPage?.backHref).toBe('/login')
}

describe('LoginCallback', () => {
    let el: LoginCallback
    const componentFixture = html`<login-callback></login-callback>`

    beforeEach(() => {
        mockRedirectToIntendedOrDefault.mockReset()
        mockAddUserSession.mockReset().mockResolvedValue(undefined)
        mockAccessTokenSet.mockReset()
        mockExpirationDateSet.mockReset()
        mockNetworkIdSet.mockReset()
        mockHandleErrorToast.mockReset()
        mockSetLocationHref.mockReset()
        mockGetLedgerScopesSupport.mockReset().mockReturnValue('unknown')
        mockCreateUserClient.mockReset().mockResolvedValue({
            request: vi.fn(async ({ method, params }) => {
                if (method === 'getLedgerScopesSupport') {
                    return {
                        scopesSupport: mockGetLedgerScopesSupport(params),
                    }
                }
                throw new Error(`Unexpected user API method: ${method}`)
            }),
        })
        sessionStorage.clear()
        setCallbackUrl()
    })

    afterEach(() => {
        // make sure toast is gone from DOM
        document.body.innerHTML = ''
        sessionStorage.clear()
        vi.unstubAllGlobals()
    })

    it('renders the loading state', async () => {
        setCallbackUrl('auth-code', oauthState)
        sessionStorage.setItem('oauth-pkce-state-123', 'pkce-verifier')
        sessionStorage.setItem('oauth-network-state-123', 'net-1')
        vi.stubGlobal(
            'fetch',
            vi.fn(() => new Promise<Response>(() => {}))
        )

        el = await fixture<LoginCallback>(componentFixture)

        const loadingState = el.shadowRoot?.querySelector(
            'wg-loading-state'
        ) as (HTMLElement & { text?: string }) | null

        expect(loadingState).not.toBeNull()
        expect(loadingState?.text).toBe('Logging in...')
    })

    it('shows a recoverable error when both code and state are missing', async () => {
        el = await fixture<LoginCallback>(componentFixture)

        expectNoAuthSideEffects()
        await expectRecoverableError(el)
    })

    it('shows a recoverable error when only the authorization code is present', async () => {
        setCallbackUrl('auth-code-only')
        el = await fixture<LoginCallback>(componentFixture)

        expectNoAuthSideEffects()
        await expectRecoverableError(el)
    })

    it('shows a recoverable error when only the state parameter is present', async () => {
        setCallbackUrl(undefined, oauthState)
        el = await fixture<LoginCallback>(componentFixture)

        expectNoAuthSideEffects()
        await expectRecoverableError(el)
    })

    it('shows a recoverable error when the PKCE verifier is missing', async () => {
        setCallbackUrl('auth-code', oauthState)
        stubOAuthFetch(tokenWithExpiry())
        el = await fixture<LoginCallback>(componentFixture)

        expectNoAuthSideEffects()
        await expectRecoverableError(el)
    })

    it('shows a recoverable error when the token endpoint returns no access token', async () => {
        setCallbackUrl('auth-code', oauthState)
        sessionStorage.setItem('oauth-pkce-state-123', 'pkce-verifier')
        sessionStorage.setItem('oauth-network-state-123', 'net-1')
        stubOAuthFetch()

        el = await fixture<LoginCallback>(componentFixture)

        await waitUntil(() =>
            (vi.mocked(fetch) as ReturnType<typeof vi.fn>).mock.calls.some(
                (c) => String(c[0]).includes('https://idp.example/token')
            )
        )

        expectNoAuthSideEffects()
        await expectRecoverableError(el)
    })

    it('shows a recoverable error when no network was stored for the OAuth state', async () => {
        setCallbackUrl('auth-code', oauthState)
        sessionStorage.setItem('oauth-pkce-state-123', 'pkce-verifier')
        stubOAuthFetch(tokenWithExpiry())

        el = await fixture<LoginCallback>(componentFixture)

        await expectRecoverableError(el)
        expect(fetch).not.toHaveBeenCalled()
        expect(mockAddUserSession).not.toHaveBeenCalled()
    })

    it('exchanges the authorization code and stores the access token', async () => {
        setCallbackUrl('auth-code', oauthState)
        sessionStorage.setItem('oauth-pkce-state-123', 'pkce-verifier')
        sessionStorage.setItem('oauth-network-state-123', 'net-1')

        const accessToken = tokenWithExpiry()
        stubOAuthFetch(accessToken)

        el = await fixture<LoginCallback>(componentFixture)

        await waitUntil(() => mockAccessTokenSet.mock.calls.length > 0)

        expect(mockAccessTokenSet).toHaveBeenCalledWith(
            accessToken,
            expect.any(String)
        )
        expect(mockExpirationDateSet).toHaveBeenCalled()
        expect(mockNetworkIdSet).toHaveBeenCalledWith(
            'net-1',
            expect.any(String)
        )
        expect(mockAddUserSession).toHaveBeenCalledWith(
            accessToken,
            'net-1',
            []
        )
        expect(sessionStorage.getItem('oauth-pkce-state-123')).toBeNull()
        expect(sessionStorage.getItem('oauth-network-state-123')).toBeNull()
        await waitUntil(
            () => mockRedirectToIntendedOrDefault.mock.calls.length > 0
        )
    })

    it('shows a recoverable error when adding the user session fails', async () => {
        const error = new Error('addSession failed')
        mockAddUserSession.mockRejectedValueOnce(error)
        setCallbackUrl('auth-code', oauthState)
        sessionStorage.setItem('oauth-pkce-state-123', 'pkce-verifier')
        sessionStorage.setItem('oauth-network-state-123', 'net-1')
        stubOAuthFetch(tokenWithExpiry())

        el = await fixture<LoginCallback>(componentFixture)

        await expectRecoverableError(el)
        expect(mockHandleErrorToast).toHaveBeenCalledWith(error)
        expect(mockRedirectToIntendedOrDefault).not.toHaveBeenCalled()
    })

    describe('requested scopes', () => {
        type ScopeReviewElement = HTMLElement & {
            origin: string
            requestedScopes: string[]
            grantedScopes: string[]
            networkScopes: string[]
            scopesSupport: string
        }

        beforeEach(() => {
            mockGetLedgerScopesSupport.mockReturnValue('supported')
        })

        const startCallback = async (
            granted: string | Record<string, unknown>
        ) => {
            setCallbackUrl('auth-code', oauthState)
            sessionStorage.setItem('oauth-pkce-state-123', 'pkce-verifier')
            sessionStorage.setItem('oauth-network-state-123', 'net-1')
            sessionStorage.setItem(
                'oauth-scopes-state-123',
                JSON.stringify({
                    requested: ['ledger:read'],
                    networkScope: 'openid daml_ledger_api',
                })
            )
            const accessToken = tokenWithExpiry(
                undefined,
                typeof granted === 'string' ? { scope: granted } : granted
            )
            stubOAuthFetch(accessToken)
            el = await fixture<LoginCallback>(componentFixture)
            return accessToken
        }

        const scopeReview = () =>
            el.shadowRoot?.querySelector<ScopeReviewElement>(
                'wg-scope-review'
            ) ?? null

        it('asks to approve a token with exactly the requested scopes', async () => {
            const accessToken = await startCallback(
                'openid daml_ledger_api ledger:read'
            )

            await waitUntil(() => scopeReview())
            expect(mockCreateUserClient).toHaveBeenCalledWith(accessToken)
            expect(mockGetLedgerScopesSupport).toHaveBeenCalledWith({
                networkId: 'net-1',
            })
            expect(scopeReview()).toMatchObject({
                requestedScopes: ['ledger:read'],
                grantedScopes: ['openid', 'daml_ledger_api', 'ledger:read'],
                networkScopes: ['openid', 'daml_ledger_api'],
                scopesSupport: 'supported',
            })
            expect(sessionStorage.getItem('oauth-scopes-state-123')).toBeNull()
            expectNoAuthSideEffects()
        })

        it('reads the granted scopes from scp', async () => {
            await startCallback({
                scp: ['openid', 'daml_ledger_api', 'ledger:read'],
            })

            await waitUntil(() => scopeReview())
            expect(scopeReview()?.grantedScopes).toEqual([
                'openid',
                'daml_ledger_api',
                'ledger:read',
            ])
        })

        it('ignores scp when the token also has a scope claim', async () => {
            await startCallback({
                scope: 'openid daml_ledger_api',
                scp: 'ledger:read',
            })

            await waitUntil(() => scopeReview())
            expect(scopeReview()?.grantedScopes).toEqual([
                'openid',
                'daml_ledger_api',
            ])
            expectNoAuthSideEffects()
        })

        it('asks for approval before storing a token with more access than requested', async () => {
            await startCallback('openid daml_ledger_api ledger:read ledger:act')

            await waitUntil(() => scopeReview())
            expect(scopeReview()?.grantedScopes).toEqual([
                'openid',
                'daml_ledger_api',
                'ledger:read',
                'ledger:act',
            ])
            expectNoAuthSideEffects()
            expect(mockNetworkIdSet).not.toHaveBeenCalled()
        })

        it("tells the user when the ledger doesn't enforce scopes", async () => {
            mockGetLedgerScopesSupport.mockReturnValue('unsupported')
            await startCallback('openid daml_ledger_api ledger:read')

            await waitUntil(() => scopeReview())
            expect(scopeReview()?.scopesSupport).toBe('unsupported')
            expectNoAuthSideEffects()
        })

        it('completes the login once the user approves', async () => {
            const accessToken = await startCallback('ledger:read ledger:act')
            await waitUntil(() => scopeReview())

            scopeReview()!.dispatchEvent(new ScopeReviewApproveEvent())

            await waitUntil(
                () => mockRedirectToIntendedOrDefault.mock.calls.length > 0
            )
            expect(mockAccessTokenSet).toHaveBeenCalledWith(
                accessToken,
                expect.any(String)
            )
            expect(mockNetworkIdSet).toHaveBeenCalledWith(
                'net-1',
                expect.any(String)
            )
            expect(mockAddUserSession).toHaveBeenCalledWith(
                accessToken,
                'net-1',
                ['ledger:read']
            )
        })

        it('returns to the login page without storing the token when the user denies', async () => {
            await startCallback('ledger:read ledger:act')
            await waitUntil(() => scopeReview())

            scopeReview()!.dispatchEvent(new ScopeReviewDenyEvent())

            await waitUntil(() => mockSetLocationHref.mock.calls.length > 0)
            expect(mockSetLocationHref.mock.calls[0]![0]).toMatch(/\/login\/?$/)
            expectNoAuthSideEffects()
        })
    })
})
