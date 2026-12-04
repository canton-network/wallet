// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    LoginConnectEvent,
    type WgLoginForm,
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
}))

const defaultAccessToken =
    'eyJ0eXAiOiJKV1QiLCJraWQiOiJrZXlJZCIsImFsZyI6IlJTMjU2In0=.' +
    btoa(
        JSON.stringify({
            exp: Math.floor(Date.now() / 1000) + 3600,
        })
    ) +
    '.signature'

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
vi.mock('@canton-network/core-wallet-ui-components', async (importOriginal) => {
    const actual =
        await importOriginal<
            typeof import('@canton-network/core-wallet-ui-components')
        >()
    return { ...actual, handleErrorToast }
})

import './login.ts'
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
            return undefined
        })
        el = await fixture<LoginUI>(componentFixture)
    })

    afterEach(() => {
        // make sure toast is gone from DOM
        document.body.innerHTML = ''
        sessionStorage.clear()
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
        vi.useRealTimers()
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
        await waitUntil(() => dappEl.networks.length === 1)

        expect(getLoginForm(dappEl)?.origin).toBe('https://dapp.example')
    })

    it('stores the scopes of a connect request for its origin', async () => {
        const originalUrl = window.location.href
        window.history.replaceState(null, '', '?scopes=ledger%3Aread')
        mockDetectCurrentOrigin.mockResolvedValue('https://dapp.example')
        try {
            const scopedEl = await fixture<LoginUI>(componentFixture)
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
                    scopes: [],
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
        try {
            const scopedEl = await fixture<LoginUI>(componentFixture)
            await waitUntil(() => scopedEl.networks.length === 1)

            dispatchConnect(
                scopedEl,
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
                        scopes: ['ledger:read', 'l:pkg:#pkg-one'],
                    },
                })
            )
            expect(mockAddUserSession).toHaveBeenCalledWith(
                defaultAccessToken,
                'net-1',
                ['ledger:read', 'l:pkg:#pkg-one']
            )
        } finally {
            window.history.replaceState(null, '', originalUrl)
        }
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
                network: ['openid', 'profile'],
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
