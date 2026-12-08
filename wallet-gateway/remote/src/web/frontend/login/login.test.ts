// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    LoginConnectEvent,
    ScopeReviewApproveEvent,
    ScopeReviewDenyEvent,
    type WgLoginForm,
    type WgScopeReview,
} from '@canton-network/core-wallet-ui-components'
import { fixture, waitUntil } from '@open-wc/testing-helpers'
import { html } from 'lit'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
    createMockUserClient,
    makeIdp,
    makePublicNetwork,
    mockRequest,
} from '../__tests__/test-helpers.ts'

const {
    mockCreateUserClient,
    handleErrorToast,
    mockRedirectToIntendedOrDefault,
    mockAddUserSession,
    mockAccessTokenSet,
    mockExpirationDateSet,
    mockNetworkIdSet,
    mockNetworkIdGet,
    mockOnboardingSessionIdSet,
    mockRequestedScopesGet,
    mockRequestedScopesSet,
    setLocationHref,
    showToast,
    mockDetectCurrentOrigin,
} = vi.hoisted(() => ({
    mockDetectCurrentOrigin: vi.fn(),
    mockRequestedScopesGet: vi.fn((): string[] => []),
    mockRequestedScopesSet: vi.fn(),
    mockCreateUserClient: vi.fn(),
    handleErrorToast: vi.fn(),
    mockRedirectToIntendedOrDefault: vi.fn(),
    mockAddUserSession: vi.fn().mockResolvedValue(undefined),
    mockAccessTokenSet: vi.fn(),
    mockExpirationDateSet: vi.fn(),
    mockNetworkIdSet: vi.fn(),
    mockNetworkIdGet: vi.fn(() => 'net-1'),
    mockOnboardingSessionIdSet: vi.fn(),
    setLocationHref: vi.fn(),
    showToast: vi.fn(),
}))

const makeAccessToken = (claims: Record<string, unknown> = {}) =>
    'eyJ0eXAiOiJKV1QiLCJraWQiOiJrZXlJZCIsImFsZyI6IlJTMjU2In0=.' +
    btoa(
        JSON.stringify({
            exp: Math.floor(Date.now() / 1000) + 3600,
            ...claims,
        })
    ) +
    '.signature'

const defaultAccessToken = makeAccessToken()

vi.mock('../index.ts', () => ({
    redirectToIntendedOrDefault: mockRedirectToIntendedOrDefault,
    addUserSession: mockAddUserSession,
}))
vi.mock('../navigation.ts', () => ({ setLocationHref }))
vi.mock('../listeners.ts', () => ({
    detectCurrentOrigin: mockDetectCurrentOrigin,
}))
vi.mock('../rpc-client.ts', () => ({
    createUserClient: mockCreateUserClient,
}))
vi.mock('../state-manager.ts', () => ({
    stateManager: {
        accessToken: {
            get: () => undefined,
            set: mockAccessTokenSet,
        },
        expirationDate: { set: mockExpirationDateSet },
        networkId: { set: mockNetworkIdSet, get: mockNetworkIdGet },
        selfIssuedLoginSessionId: { set: mockOnboardingSessionIdSet },
        requestedScopes: {
            get: mockRequestedScopesGet,
            set: mockRequestedScopesSet,
        },
        currentOrigin: { get: vi.fn(), set: vi.fn(), clear: vi.fn() },
    },
}))
vi.mock('../utils.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../utils.ts')>()),
    showToast,
}))
vi.mock('@canton-network/core-wallet-ui-components', async (importOriginal) => {
    const actual =
        await importOriginal<
            typeof import('@canton-network/core-wallet-ui-components')
        >()
    return { ...actual, handleErrorToast }
})

import { SESSION_EXPIRED_TOAST } from '../constants.ts'
import './login.ts'
import type { AuthVerdict } from '../index.ts'
import type { LoginUI } from './login.ts'

const selfSignedNetwork = makePublicNetwork({
    id: 'net-1',
    name: 'Self Signed Network',
    authMethod: 'client_credentials',
})
const selfSignedIdp = makeIdp({ id: 'idp-1', type: 'self_signed' })

const oauthConfigUrl = 'https://idp.example/.well-known/openid-configuration'
const oauthNetwork = makePublicNetwork({
    id: 'net-oauth',
    name: 'OAuth Network',
    authMethod: 'authorization_code',
    audience: 'audience',
    scope: 'openid profile',
    clientId: 'oauth-client-id',
})
const oauthIdp = makeIdp({
    id: 'idp-oauth',
    type: 'oauth',
    configUrl: oauthConfigUrl,
})

function dispatchConnect(
    el: LoginUI,
    network = selfSignedNetwork,
    idp = selfSignedIdp,
    clientId = 'client-id',
    clientSecret = 'client-secret',
    username?: string
) {
    el.shadowRoot
        ?.querySelector('wg-login-form')
        ?.dispatchEvent(
            new LoginConnectEvent(
                network,
                idp,
                clientId,
                clientSecret,
                username
            )
        )
}

// Stands in for <user-ui-auth-redirect>, which is mocked away with ../index.js
async function settleAuth(el: LoginUI, verdict: AuthVerdict) {
    el.shadowRoot
        ?.querySelector('user-ui-auth-redirect')
        ?.dispatchEvent(
            new CustomEvent('auth-settled', { detail: { verdict } })
        )
    await el.updateComplete
}

function getLoginForm(el: LoginUI): WgLoginForm | null {
    return el.shadowRoot?.querySelector('wg-login-form') ?? null
}

function stubOAuthConfigFetch(
    authorizationEndpoint = 'https://idp.example/authorize'
) {
    vi.stubGlobal(
        'fetch',
        vi.fn(async (input: string | URL) => {
            const url = new URL(input).href
            if (url === oauthConfigUrl) {
                return new Response(
                    JSON.stringify({
                        authorization_endpoint: authorizationEndpoint,
                    }),
                    { status: 200 }
                )
            }
            return new Response('{}', { status: 404 })
        })
    )
}

describe('LoginUI', () => {
    let el: LoginUI
    const componentFixture = html`<user-ui-login></user-ui-login>`

    beforeEach(async () => {
        mockCreateUserClient.mockReset()
        mockRequest.mockReset()
        handleErrorToast.mockReset()
        mockRedirectToIntendedOrDefault.mockReset()
        mockAddUserSession.mockClear()
        mockAccessTokenSet.mockReset()
        mockExpirationDateSet.mockReset()
        mockNetworkIdSet.mockReset()
        mockNetworkIdGet.mockReset()
        mockNetworkIdGet.mockReturnValue('net-1')
        mockOnboardingSessionIdSet.mockReset()
        mockRequestedScopesGet.mockReset()
        mockRequestedScopesGet.mockReturnValue([])
        mockRequestedScopesSet.mockReset()
        setLocationHref.mockReset()
        mockDetectCurrentOrigin.mockReset()
        mockDetectCurrentOrigin.mockResolvedValue(window.origin)
        mockCreateUserClient.mockResolvedValue(createMockUserClient())
        mockRequest.mockImplementation(async ({ method }) => {
            if (method === 'listNetworks') {
                return { networks: [selfSignedNetwork] }
            }
            if (method === 'listIdps') {
                return { idps: [selfSignedIdp] }
            }
            if (method === 'selfSignedAccessToken') {
                return { accessToken: defaultAccessToken }
            }
            if (method === 'startSelfIssuedLoginSession') {
                return { sessionId: 'onboarding-session-1' }
            }
            if (method === 'getLedgerScopesSupport') {
                return { scopesSupport: 'unknown' }
            }
            return undefined
        })
        el = await fixture<LoginUI>(componentFixture)
        await settleAuth(el, 'show-page')
    })

    // Answers the token and scopes support requests, the rest as by default
    function mockSelfSignedLogin(
        accessToken: string,
        scopesSupport: 'supported' | 'unsupported' | 'unknown'
    ) {
        const defaultRequest = mockRequest.getMockImplementation()!
        mockRequest.mockImplementation(async (args) => {
            if (args.method === 'selfSignedAccessToken') return { accessToken }
            if (args.method === 'getLedgerScopesSupport') {
                return { scopesSupport }
            }
            return defaultRequest(args)
        })
    }

    async function withUrlQuery(query: string, test: () => Promise<void>) {
        const originalUrl = window.location.href
        window.history.replaceState(null, '', query)
        try {
            await test()
        } finally {
            window.history.replaceState(null, '', originalUrl)
        }
    }

    async function connectedFixture(): Promise<LoginUI> {
        const loginEl = await fixture<LoginUI>(componentFixture)
        await settleAuth(loginEl, 'show-page')
        await waitUntil(() => loginEl.networks.length === 1)
        dispatchConnect(loginEl)
        return loginEl
    }

    function getScopeReview(loginEl: LoginUI): WgScopeReview | null {
        return loginEl.shadowRoot?.querySelector('wg-scope-review') ?? null
    }

    afterEach(() => {
        // make sure toast is gone from DOM
        document.body.innerHTML = ''
        sessionStorage.clear()
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
        vi.useRealTimers()
    })

    it('says why when an open page logged the user out', async () => {
        showToast.mockClear()
        history.replaceState({}, '', '/login?sessionExpired')

        await fixture<LoginUI>(html`<user-ui-login></user-ui-login>`)

        expect(showToast).toHaveBeenCalledWith(
            SESSION_EXPIRED_TOAST.title,
            SESSION_EXPIRED_TOAST.message,
            SESSION_EXPIRED_TOAST.type
        )
        // Not again after a reload
        expect(window.location.search).toBe('')
    })

    it('shows no toast without a reason', async () => {
        showToast.mockClear()
        history.replaceState({}, '', '/login')

        await fixture<LoginUI>(html`<user-ui-login></user-ui-login>`)

        expect(showToast).not.toHaveBeenCalled()
    })

    it('hides the login form until the user is known not to be logged in', async () => {
        const pending = await fixture<LoginUI>(componentFixture)
        expect(getLoginForm(pending)).toBeNull()

        await settleAuth(pending, 'redirecting')
        expect(getLoginForm(pending)).toBeNull()
        expect(
            pending.shadowRoot?.querySelector('wg-loading-state')
        ).not.toBeNull()

        await settleAuth(pending, 'show-page')
        expect(getLoginForm(pending)).not.toBeNull()
    })

    it('shows the login form when the session could not be verified', async () => {
        const pending = await fixture<LoginUI>(componentFixture)

        await settleAuth(pending, 'unavailable')

        expect(getLoginForm(pending)).not.toBeNull()
    })

    it('renders the login form with loaded networks and idps', async () => {
        await waitUntil(() => el.networks.length === 1)

        expect(el.shadowRoot?.querySelector('wg-login-form')).not.toBeNull()
        expect(el.idps).toHaveLength(1)
    })

    it('passes scopes from the URL query to the login form', async () => {
        const originalUrl = window.location.href
        window.history.replaceState(
            null,
            '',
            '?scopes=ledger%3Aread&scopes=l%3Apkg%3A%23pkg-one'
        )
        try {
            const scopedEl = await fixture<LoginUI>(componentFixture)
            await settleAuth(scopedEl, 'show-page')
            await waitUntil(() => scopedEl.networks.length === 1)

            expect(getLoginForm(scopedEl)?.scopes).toEqual([
                'ledger:read',
                'l:pkg:#pkg-one',
            ])
        } finally {
            window.history.replaceState(null, '', originalUrl)
        }
    })

    it('passes the current origin to the login form', async () => {
        mockDetectCurrentOrigin.mockResolvedValue('https://dapp.example')
        const dappEl = await fixture<LoginUI>(componentFixture)
        await settleAuth(dappEl, 'show-page')
        await waitUntil(() => dappEl.networks.length === 1)

        expect(getLoginForm(dappEl)?.origin).toBe('https://dapp.example')
    })

    it('stores the scopes of a connect request for its origin', async () => {
        const originalUrl = window.location.href
        window.history.replaceState(null, '', '?scopes=ledger%3Aread')
        mockDetectCurrentOrigin.mockResolvedValue('https://dapp.example')
        try {
            const scopedEl = await fixture<LoginUI>(componentFixture)
            await settleAuth(scopedEl, 'show-page')
            await waitUntil(() => scopedEl.networks.length === 1)

            expect(mockRequestedScopesSet).toHaveBeenCalledWith(
                ['ledger:read'],
                'https://dapp.example'
            )
            expect(mockRequestedScopesGet).not.toHaveBeenCalledWith(
                'https://dapp.example'
            )
        } finally {
            window.history.replaceState(null, '', originalUrl)
        }
    })

    it('stores no scopes for a connect request with an empty scopes param', async () => {
        const originalUrl = window.location.href
        window.history.replaceState(null, '', '?scopes=')
        mockRequestedScopesGet.mockReturnValue(['ledger:read'])
        try {
            const scopedEl = await fixture<LoginUI>(componentFixture)
            await settleAuth(scopedEl, 'show-page')
            await waitUntil(() => scopedEl.networks.length === 1)

            expect(mockRequestedScopesSet).toHaveBeenCalledWith(
                [],
                window.origin
            )
            expect(getLoginForm(scopedEl)?.scopes).toEqual([])
        } finally {
            window.history.replaceState(null, '', originalUrl)
        }
    })

    it('uses the stored scopes when the URL is not a connect request', async () => {
        mockDetectCurrentOrigin.mockResolvedValue('https://dapp.example')
        mockRequestedScopesGet.mockReturnValue(['ledger:read'])
        const redirectedEl = await fixture<LoginUI>(componentFixture)
        await settleAuth(redirectedEl, 'show-page')
        await waitUntil(() => redirectedEl.networks.length === 1)

        expect(mockRequestedScopesGet).toHaveBeenCalledWith(
            'https://dapp.example'
        )
        expect(mockRequestedScopesSet).not.toHaveBeenCalled()
        expect(getLoginForm(redirectedEl)?.scopes).toEqual(['ledger:read'])
    })

    it('passes no scopes when the URL has no scopes query and none are stored', async () => {
        await waitUntil(() => el.networks.length === 1)

        expect(getLoginForm(el)?.scopes).toEqual([])
    })

    it('redirects after self-signed connect succeeds', async () => {
        await waitUntil(() => el.networks.length === 1)

        dispatchConnect(el)

        await waitUntil(
            () => mockRedirectToIntendedOrDefault.mock.calls.length > 0
        )

        expect(mockNetworkIdSet).toHaveBeenCalledWith(
            'net-1',
            expect.any(String)
        )
        expect(mockAccessTokenSet).toHaveBeenCalledWith(
            defaultAccessToken,
            expect.any(String)
        )
        expect(mockExpirationDateSet).toHaveBeenCalled()
        expect(mockAddUserSession).toHaveBeenCalledWith(
            defaultAccessToken,
            'net-1',
            []
        )
        expect(mockRedirectToIntendedOrDefault).toHaveBeenCalled()
    })

    it('starts a self-issued login session and opens the self-issued login page', async () => {
        await waitUntil(() => el.networks.length === 1)
        const network = makePublicNetwork({
            id: 'self-issued-network',
            authMethod: 'self_issued',
        })

        dispatchConnect(
            el,
            network,
            selfSignedIdp,
            undefined,
            undefined,
            'alice'
        )

        await waitUntil(() => setLocationHref.mock.calls.length > 0)
        expect(mockRequest).toHaveBeenCalledWith({
            method: 'startSelfIssuedLoginSession',
            params: {
                username: 'alice',
                networkId: 'self-issued-network',
                origin: window.location.origin,
                scopes: [],
            },
        })
        expect(mockOnboardingSessionIdSet).toHaveBeenCalledWith(
            'onboarding-session-1',
            window.location.origin
        )
        const redirectUrl = new URL(setLocationHref.mock.calls[0]![0])
        expect(redirectUrl.pathname).toBe('/self-issued-login/')
        expect(redirectUrl.search).toBe('')
    })

    it('sends the client secret from the login form', async () => {
        await waitUntil(() => el.networks.length === 1)

        dispatchConnect(
            el,
            selfSignedNetwork,
            selfSignedIdp,
            'client-id',
            'network-secret'
        )

        await waitUntil(
            () => mockRedirectToIntendedOrDefault.mock.calls.length > 0
        )

        expect(mockRequest).toHaveBeenCalledWith(
            expect.objectContaining({
                method: 'selfSignedAccessToken',
                params: {
                    networkId: 'net-1',
                    clientId: 'client-id',
                    clientSecret: 'network-secret',
                },
            })
        )
        expect(mockRedirectToIntendedOrDefault).toHaveBeenCalled()
    })

    it('requests a self-signed token with the scopes from the URL query', async () => {
        const originalUrl = window.location.href
        window.history.replaceState(
            null,
            '',
            '?scopes=ledger%3Aread&scopes=l%3Apkg%3A%23pkg-one'
        )
        const accessToken = makeAccessToken({
            scope: 'ledger:read l:pkg:#pkg-one',
        })
        mockSelfSignedLogin(accessToken, 'supported')
        try {
            const scopedEl = await fixture<LoginUI>(componentFixture)
            await settleAuth(scopedEl, 'show-page')
            await waitUntil(() => scopedEl.networks.length === 1)

            dispatchConnect(
                scopedEl,
                selfSignedNetwork,
                selfSignedIdp,
                'client-id',
                'network-secret'
            )

            await waitUntil(() => getScopeReview(scopedEl))
            getScopeReview(scopedEl)!.dispatchEvent(
                new ScopeReviewApproveEvent()
            )
            await waitUntil(
                () => mockRedirectToIntendedOrDefault.mock.calls.length > 0
            )
            expect(mockRequest).toHaveBeenCalledWith(
                expect.objectContaining({
                    method: 'selfSignedAccessToken',
                    params: {
                        networkId: 'net-1',
                        clientId: 'client-id',
                        clientSecret: 'network-secret',
                        scopes: ['ledger:read', 'l:pkg:#pkg-one'],
                    },
                })
            )
            expect(mockAddUserSession).toHaveBeenCalledWith(
                accessToken,
                'net-1',
                ['ledger:read', 'l:pkg:#pkg-one']
            )
        } finally {
            window.history.replaceState(null, '', originalUrl)
        }
    })

    it("checks the network's scopes support with the issued token", async () => {
        await waitUntil(() => el.networks.length === 1)

        dispatchConnect(el)

        await waitUntil(
            () => mockRedirectToIntendedOrDefault.mock.calls.length > 0
        )
        expect(mockCreateUserClient).toHaveBeenCalledWith(defaultAccessToken)
        expect(mockRequest).toHaveBeenCalledWith({
            method: 'getLedgerScopesSupport',
            params: { networkId: 'net-1' },
        })
    })

    it("asks to approve the token's access before adding the session", async () => {
        await withUrlQuery('?scopes=ledger%3Aread', async () => {
            const accessToken = makeAccessToken({ scope: 'ledger:read' })
            mockSelfSignedLogin(accessToken, 'unsupported')

            const loginEl = await connectedFixture()

            await waitUntil(() => getScopeReview(loginEl))
            const review = getScopeReview(loginEl)!
            expect(review.requestedScopes).toEqual(['ledger:read'])
            expect(review.grantedScopes).toEqual(['ledger:read'])
            expect(review.scopesSupport).toBe('unsupported')
            expect(mockAccessTokenSet).not.toHaveBeenCalled()
            expect(mockAddUserSession).not.toHaveBeenCalled()

            review.dispatchEvent(new ScopeReviewApproveEvent())

            await waitUntil(
                () => mockRedirectToIntendedOrDefault.mock.calls.length > 0
            )
            expect(mockAccessTokenSet).toHaveBeenCalledWith(
                accessToken,
                expect.any(String)
            )
            expect(mockAddUserSession).toHaveBeenCalledWith(
                accessToken,
                'net-1',
                ['ledger:read']
            )
        })
    })

    it('asks to approve a token with exactly the requested scopes', async () => {
        await withUrlQuery('?scopes=ledger%3Aread', async () => {
            const accessToken = makeAccessToken({ scope: 'ledger:read' })
            mockSelfSignedLogin(accessToken, 'supported')

            const loginEl = await connectedFixture()

            await waitUntil(() => getScopeReview(loginEl))
            const review = getScopeReview(loginEl)!
            expect(review.requestedScopes).toEqual(['ledger:read'])
            expect(review.grantedScopes).toEqual(['ledger:read'])
            expect(review.scopesSupport).toBe('supported')
            expect(mockAccessTokenSet).not.toHaveBeenCalled()
            expect(mockAddUserSession).not.toHaveBeenCalled()

            review.dispatchEvent(new ScopeReviewApproveEvent())

            await waitUntil(
                () => mockRedirectToIntendedOrDefault.mock.calls.length > 0
            )
            expect(mockAddUserSession).toHaveBeenCalledWith(
                accessToken,
                'net-1',
                ['ledger:read']
            )
        })
    })

    it('drops the token when the user cancels the access review', async () => {
        await withUrlQuery('?scopes=ledger%3Aread', async () => {
            mockSelfSignedLogin(
                makeAccessToken({ scope: 'ledger:read' }),
                'unknown'
            )

            const loginEl = await connectedFixture()

            await waitUntil(() => getScopeReview(loginEl))
            getScopeReview(loginEl)!.dispatchEvent(new ScopeReviewDenyEvent())

            await waitUntil(() => getLoginForm(loginEl))
            expect(getLoginForm(loginEl)?.message).toBe(
                'Connection cancelled. You can log in again.'
            )
            expect(getLoginForm(loginEl)?.messageType).toBe('info')
            expect(mockAccessTokenSet).not.toHaveBeenCalled()
            expect(mockAddUserSession).not.toHaveBeenCalled()
            expect(mockRedirectToIntendedOrDefault).not.toHaveBeenCalled()
        })
    })

    it('asks to approve full access on a ledger that enforces scopes', async () => {
        mockSelfSignedLogin(defaultAccessToken, 'supported')

        const loginEl = await connectedFixture()

        await waitUntil(() => getScopeReview(loginEl))
        expect(getScopeReview(loginEl)!.requestedScopes).toEqual([])
        expect(mockAddUserSession).not.toHaveBeenCalled()
    })

    it('starts a self-issued login session with the scopes from the URL query', async () => {
        const originalUrl = window.location.href
        window.history.replaceState(
            null,
            '',
            '?scopes=ledger%3Aread&scopes=l%3Apkg%3A%23pkg-one'
        )
        try {
            const scopedEl = await fixture<LoginUI>(componentFixture)
            await settleAuth(scopedEl, 'show-page')
            await waitUntil(() => scopedEl.networks.length === 1)

            dispatchConnect(
                scopedEl,
                makePublicNetwork({
                    id: 'self-issued-network',
                    authMethod: 'self_issued',
                }),
                selfSignedIdp,
                undefined,
                undefined,
                'alice'
            )

            await waitUntil(() => setLocationHref.mock.calls.length > 0)
            expect(mockRequest).toHaveBeenCalledWith({
                method: 'startSelfIssuedLoginSession',
                params: {
                    username: 'alice',
                    networkId: 'self-issued-network',
                    origin: window.location.origin,
                    scopes: ['ledger:read', 'l:pkg:#pkg-one'],
                },
            })
            const redirectUrl = new URL(setLocationHref.mock.calls[0]![0])
            expect(redirectUrl.pathname).toBe('/self-issued-login/')
        } finally {
            window.history.replaceState(null, '', originalUrl)
        }
    })

    it('shows loading state while connecting', async () => {
        await waitUntil(() => el.networks.length === 1)

        let resolveToken: ((value: { accessToken: string }) => void) | undefined
        const defaultRequest = mockRequest.getMockImplementation()!
        mockRequest.mockImplementation((args) =>
            args.method === 'selfSignedAccessToken'
                ? new Promise((resolve) => {
                      resolveToken = resolve
                  })
                : defaultRequest(args)
        )

        dispatchConnect(el)

        await waitUntil(() => el.connecting)
        expect(el.shadowRoot?.querySelector('wg-loading-state')).not.toBeNull()
        expect(el.connectingMessage).toBe(
            'Connecting to Self Signed Network...'
        )

        await waitUntil(() => resolveToken)
        resolveToken!({ accessToken: defaultAccessToken })
        await waitUntil(
            () => mockRedirectToIntendedOrDefault.mock.calls.length > 0
        )
    })

    it('calls handleErrorToast when loading networks fails', async () => {
        mockRequest.mockRejectedValue(new Error('list failed'))
        el = await fixture<LoginUI>(componentFixture)

        await waitUntil(() => handleErrorToast.mock.calls.length > 0)

        expect(handleErrorToast).toHaveBeenCalled()
    })

    it('calls handleErrorToast when loading idps fails', async () => {
        mockRequest.mockImplementation(async ({ method }) => {
            if (method === 'listNetworks') {
                return { networks: [selfSignedNetwork] }
            }
            if (method === 'listIdps') {
                throw new Error('idp list failed')
            }
            return undefined
        })
        el = await fixture<LoginUI>(componentFixture)

        await waitUntil(() => handleErrorToast.mock.calls.length > 0)

        expect(handleErrorToast).toHaveBeenCalled()
    })

    it('shows a form error when connect fails', async () => {
        await waitUntil(() => el.networks.length === 1)
        mockRequest.mockImplementation(async ({ method }) => {
            if (method === 'listNetworks') {
                return { networks: [selfSignedNetwork] }
            }
            if (method === 'listIdps') {
                return { idps: [selfSignedIdp] }
            }
            if (method === 'selfSignedAccessToken') {
                throw new Error('auth failed')
            }
            return undefined
        })

        dispatchConnect(el)

        await waitUntil(() => handleErrorToast.mock.calls.length > 0)
        await waitUntil(() => !el.connecting)

        expect(handleErrorToast).toHaveBeenCalled()
        expect(getLoginForm(el)?.message).toBe(
            'Unable to connect. Please try again.'
        )
        expect(getLoginForm(el)?.messageType).toBe('error')
        expect(mockRedirectToIntendedOrDefault).not.toHaveBeenCalled()
    })

    it('shows an error for unsupported identity provider types', async () => {
        await waitUntil(() => el.networks.length === 1)

        dispatchConnect(
            el,
            selfSignedNetwork,
            // @ts-expect-error testing handling of unsupported type on purpose
            makeIdp({ id: 'idp-1', type: 'saml' })
        )

        await waitUntil(() => !el.connecting)

        expect(getLoginForm(el)?.message).toBe(
            'This authentication type is not supported yet.'
        )
        expect(getLoginForm(el)?.messageType).toBe('error')
        expect(mockRedirectToIntendedOrDefault).not.toHaveBeenCalled()
    })

    it('shows an error for oauth networks without authorization_code', async () => {
        await waitUntil(() => el.networks.length === 1)

        dispatchConnect(el, selfSignedNetwork, oauthIdp)

        await waitUntil(() => !el.connecting)

        expect(getLoginForm(el)?.message).toBe(
            'This authentication method is not valid.'
        )
        expect(getLoginForm(el)?.messageType).toBe('error')
        expect(mockRedirectToIntendedOrDefault).not.toHaveBeenCalled()
    })

    it('starts oauth authorization_code flow and redirects to the IdP', async () => {
        await waitUntil(() => el.networks.length === 1)

        vi.useFakeTimers({ shouldAdvanceTime: true })
        stubOAuthConfigFetch()

        dispatchConnect(el, oauthNetwork, oauthIdp, 'oauth-client-id')

        await waitUntil(() => el.connectingMessage.includes('Redirecting to'))

        expect(el.shadowRoot?.querySelector('wg-loading-state')).not.toBeNull()
        expect(el.connectingMessage).toBe('Redirecting to OAuth Network...')
        expect(mockNetworkIdSet).toHaveBeenCalledWith(
            'net-oauth',
            expect.any(String)
        )
        expect(vi.mocked(fetch)).toHaveBeenCalledWith(oauthConfigUrl, {
            headers: { Accept: 'application/json' },
        })

        const storedKeys = Object.keys(sessionStorage).filter((key) =>
            key.startsWith('oauth-pkce-')
        )
        expect(storedKeys).toHaveLength(1)
        expect(sessionStorage.getItem(storedKeys[0]!)).toBeTruthy()

        vi.advanceTimersByTime(250)

        expect(setLocationHref).toHaveBeenCalledOnce()
        const redirectUrl = setLocationHref.mock.calls[0]![0] as string
        expect(redirectUrl).toContain('https://idp.example/authorize')
        expect(redirectUrl).toContain('response_type=code')
        expect(redirectUrl).toContain('client_id=oauth-client-id')
        expect(redirectUrl).toContain('code_challenge_method=S256')
        const state = JSON.parse(
            atob(new URL(redirectUrl).searchParams.get('state')!)
        )
        expect(sessionStorage.getItem(`oauth-network-${state.stateId}`)).toBe(
            'net-oauth'
        )
        expect(mockRedirectToIntendedOrDefault).not.toHaveBeenCalled()
    })

    it('requests only the network scope from the IdP when no scopes are requested', async () => {
        await waitUntil(() => el.networks.length === 1)
        vi.useFakeTimers({ shouldAdvanceTime: true })
        stubOAuthConfigFetch()

        dispatchConnect(el, oauthNetwork, oauthIdp, 'oauth-client-id')
        await waitUntil(() => el.connectingMessage.includes('Redirecting to'))
        vi.advanceTimersByTime(250)

        const redirectUrl = new URL(setLocationHref.mock.calls[0]![0])
        expect(redirectUrl.searchParams.get('scope')).toBe('openid profile')
    })

    it('adds the requested scopes to the network scope sent to the IdP', async () => {
        const originalUrl = window.location.href
        window.history.replaceState(
            null,
            '',
            '?scopes=ledger%3Aread&scopes=openid&scopes=users%3Aself'
        )
        try {
            const scopedEl = await fixture<LoginUI>(componentFixture)
            await settleAuth(scopedEl, 'show-page')
            await waitUntil(() => scopedEl.networks.length === 1)
            vi.useFakeTimers({ shouldAdvanceTime: true })
            stubOAuthConfigFetch()

            dispatchConnect(scopedEl, oauthNetwork, oauthIdp, 'oauth-client-id')
            await waitUntil(() =>
                scopedEl.connectingMessage.includes('Redirecting to')
            )
            vi.advanceTimersByTime(250)

            const redirectUrl = new URL(setLocationHref.mock.calls[0]![0])
            expect(redirectUrl.searchParams.get('scope')).toBe(
                'openid profile ledger:read users:self'
            )
            const { stateId } = JSON.parse(
                atob(redirectUrl.searchParams.get('state')!)
            )
            expect(
                JSON.parse(sessionStorage.getItem(`oauth-scopes-${stateId}`)!)
            ).toEqual({
                requested: ['ledger:read', 'openid', 'users:self'],
                networkScope: 'openid profile',
            })
        } finally {
            window.history.replaceState(null, '', originalUrl)
        }
    })

    it('refuses a requested scope with whitespace inside before redirecting to the IdP', async () => {
        const originalUrl = window.location.href
        window.history.replaceState(
            null,
            '',
            '?scopes=ledger%3Aread%20daml_admin'
        )
        stubOAuthConfigFetch()
        try {
            const scopedEl = await fixture<LoginUI>(componentFixture)
            await settleAuth(scopedEl, 'show-page')
            await waitUntil(() => scopedEl.networks.length === 1)

            dispatchConnect(scopedEl, oauthNetwork, oauthIdp, 'oauth-client-id')

            await waitUntil(() => getLoginForm(scopedEl)?.message)
            expect(getLoginForm(scopedEl)?.message).toBe(
                'Scope "ledger:read daml_admin" must not contain whitespace'
            )
            expect(getLoginForm(scopedEl)?.messageType).toBe('error')
            expect(scopedEl.connecting).toBe(false)
            expect(vi.mocked(fetch)).not.toHaveBeenCalled()
            expect(setLocationHref).not.toHaveBeenCalled()
        } finally {
            window.history.replaceState(null, '', originalUrl)
        }
    })
})
