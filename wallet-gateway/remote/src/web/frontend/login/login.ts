// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    fetchOidcDiscovery,
    findInvalidScope,
    jwtExpiresAt,
    mergeScopes,
} from '@canton-network/core-wallet-auth'
import {
    BaseElement,
    handleErrorToast,
    type LoginConnectEvent,
    type WgLoginForm,
    toRelHref,
} from '@canton-network/core-wallet-ui-components'
import '@canton-network/core-wallet-ui-components'
import type {
    PublicNetwork,
    Idp,
} from '@canton-network/core-wallet-user-rpc-client'
import { html } from 'lit'
import { customElement, state } from 'lit/decorators.js'

import { SESSION_EXPIRED_PARAM, SESSION_EXPIRED_TOAST } from '../constants.ts'
import {
    redirectToIntendedOrDefault,
    addUserSession,
    type AuthSettledEvent,
} from '../index.ts'
import { detectCurrentOrigin } from '../listeners.ts'
import '../index.ts'
import { setLocationHref } from '../navigation.ts'
import { saveOAuthRequestedScopes } from '../oauth-scopes.ts'
import { createUserClient } from '../rpc-client.ts'
import { pendingScopeReview, type PendingScopeReview } from '../scope-review.ts'
import { stateManager } from '../state-manager.ts'
import { getRequestedScopesFromUrl, showToast } from '../utils.ts'

const PKCE_CODE_VERIFIER_LENGTH = 64

const toBase64Url = (bytes: Uint8Array): string => {
    const binary = String.fromCharCode(...bytes)
    return btoa(binary)
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '')
}

const createPkcePair = async (): Promise<{
    verifier: string
    challenge: string
}> => {
    const verifierBytes = crypto.getRandomValues(
        new Uint8Array(PKCE_CODE_VERIFIER_LENGTH)
    )
    const verifier = toBase64Url(verifierBytes)

    const digest = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(verifier)
    )

    return {
        verifier,
        challenge: toBase64Url(new Uint8Array(digest)),
    }
}

@customElement('user-ui-login')
export class LoginUI extends BaseElement {
    @state()
    accessor networks: PublicNetwork[] = []

    @state()
    accessor idps: Idp[] = []

    @state()
    accessor loading = true

    @state()
    accessor connecting = false

    @state()
    accessor connectingMessage = 'Connecting...'

    @state()
    accessor origin = ''

    @state()
    accessor pendingReview: PendingScopeReview | undefined

    @state()
    accessor approving = false

    // Undefined when the page wasn't opened by a dApp connect request, e.g. after a redirect within the gateway
    private readonly urlScopes = getRequestedScopesFromUrl()

    @state()
    accessor scopes: string[] = this.urlScopes ?? []

    // The form stays hidden until it is known that the user isn't logged in
    // already. Otherwise it shows up briefly before the redirect to the wallet.
    @state()
    private accessor showForm = false

    private handleAuthSettled(e: AuthSettledEvent) {
        this.showForm = e.detail.verdict !== 'redirecting'
    }

    private async loadNetworks() {
        const currentOrigin = await detectCurrentOrigin()
        const userClient = await createUserClient(
            await stateManager.accessToken.get(currentOrigin)
        )
        const response = await userClient.request({ method: 'listNetworks' })
        return response.networks
    }

    private async loadIdps() {
        const currentOrigin = await detectCurrentOrigin()
        const userClient = await createUserClient(
            await stateManager.accessToken.get(currentOrigin)
        )
        const response = await userClient.request({ method: 'listIdps' })
        return response.idps
    }

    private showSessionExpiredToastIfNeeded() {
        const url = new URL(window.location.href)
        if (!url.searchParams.has(SESSION_EXPIRED_PARAM)) return

        const { title, message, type } = SESSION_EXPIRED_TOAST
        showToast(title, message, type)
        url.searchParams.delete(SESSION_EXPIRED_PARAM)
        window.history.replaceState({}, '', url.toString())
    }

    async connectedCallback() {
        super.connectedCallback()
        this.showSessionExpiredToastIfNeeded()
        try {
            // Connecting needs both, so fetch them together and publish them update once both are resolved

            const [networks, idps, origin] = await Promise.all([
                this.loadNetworks(),
                this.loadIdps(),
                detectCurrentOrigin(),
            ])
            this.networks = networks
            this.idps = idps
            this.origin = origin
            this.loadRequestedScopes(origin)
        } catch (e) {
            handleErrorToast(e)
        } finally {
            this.loading = false
        }
    }

    // A connect request sets the scopes for its origin. Other visits reuse the latest ones, so they survive redirects back to this page.
    private loadRequestedScopes(origin: string) {
        if (this.urlScopes) {
            stateManager.requestedScopes.set(this.urlScopes, origin)
        } else {
            this.scopes = stateManager.requestedScopes.get(origin)
        }
    }

    private get _loginForm(): WgLoginForm | null {
        return this.renderRoot.querySelector<WgLoginForm>('wg-login-form')
    }

    private async showLoginError(message: string) {
        this.connecting = false
        await this.updateComplete
        this._loginForm?.setMessage(message, 'error')
    }

    private async handleConnect(e: LoginConnectEvent) {
        const {
            selectedNetwork,
            selectedIdp,
            clientId,
            clientSecret,
            username,
        } = e

        this.connecting = true
        this.connectingMessage = `Connecting to ${selectedNetwork.name}...`
        const currentOrigin = await detectCurrentOrigin()
        stateManager.networkId.set(selectedNetwork.id, currentOrigin)

        try {
            if (selectedNetwork.authMethod === 'self_issued') {
                const onboardingUsername = username?.trim()
                if (!onboardingUsername) {
                    await this.showLoginError('Username is required.')
                    return
                }

                const userClient = await createUserClient()
                const { sessionId } = await userClient.request({
                    method: 'startSelfIssuedLoginSession',
                    params: {
                        username: onboardingUsername,
                        networkId: selectedNetwork.id,
                        origin: currentOrigin,
                        scopes: this.scopes,
                    },
                })
                stateManager.selfIssuedLoginSessionId.set(
                    sessionId,
                    currentOrigin
                )

                setLocationHref(
                    new URL(
                        toRelHref('/self-issued-login'),
                        window.location.origin
                    ).toString()
                )
                return
            }

            if (selectedIdp.type === 'self_signed') {
                const accessToken = await this.selfSign(
                    selectedNetwork.id,
                    clientId ?? '',
                    clientSecret ?? ''
                )
                const review = await pendingScopeReview({
                    accessToken,
                    networkId: selectedNetwork.id,
                    requested: this.scopes,
                    networkScope: selectedNetwork.scope,
                })
                if (review) {
                    this.pendingReview = review
                    this.connecting = false
                    return
                }
                await this.completeLogin(accessToken, selectedNetwork.id)
                return
            }

            if (selectedIdp.type === 'oauth') {
                if (selectedNetwork.authMethod === 'authorization_code') {
                    // TODO probably I should check it only once at dapp-api level
                    const invalidScope = findInvalidScope(this.scopes)
                    if (invalidScope !== undefined) {
                        await this.showLoginError(
                            `Scope "${invalidScope}" must not contain whitespace`
                        )
                        return
                    }

                    const redirectUri = new URL(
                        toRelHref('/callback'),
                        window.location.origin
                    ).toString()

                    const config = await fetchOidcDiscovery(
                        selectedIdp.configUrl
                    )
                    if (!config.authorization_endpoint) {
                        throw new Error(
                            'OIDC discovery document has no authorization_endpoint'
                        )
                    }

                    const statePayload = {
                        configUrl: selectedIdp.configUrl,
                        clientId: selectedNetwork.clientId,
                        audience: selectedNetwork.audience,
                        stateId: crypto.randomUUID(),
                    }

                    const { verifier, challenge } = await createPkcePair()
                    sessionStorage.setItem(
                        `oauth-pkce-${statePayload.stateId}`,
                        verifier
                    )
                    // The callback takes the network from here: unlike the
                    // localStorage, no other tab or auth check clears it
                    sessionStorage.setItem(
                        `oauth-network-${statePayload.stateId}`,
                        selectedNetwork.id
                    )
                    // The callback compares them with the scopes of the issued token
                    saveOAuthRequestedScopes(statePayload.stateId, {
                        requested: this.scopes,
                        networkScope: selectedNetwork.scope,
                    })

                    const params = new URLSearchParams({
                        response_type: 'code',
                        client_id: selectedNetwork.clientId || '',
                        redirect_uri: redirectUri,
                        nonce: crypto.randomUUID(),
                        scope: mergeScopes(
                            selectedNetwork.scope || '',
                            this.scopes
                        ),
                        audience: selectedNetwork.audience || '',
                        state: btoa(JSON.stringify(statePayload)),
                        code_challenge: challenge,
                        code_challenge_method: 'S256',
                    })

                    this.connectingMessage = `Redirecting to ${selectedNetwork.name}...`

                    setTimeout(() => {
                        setLocationHref(
                            `${config.authorization_endpoint}?${params.toString()}`
                        )
                    }, 250)
                    return
                }

                await this.showLoginError(
                    'This authentication method is not valid.'
                )
                return
            }

            await this.showLoginError(
                'This authentication type is not supported yet.'
            )
        } catch (error) {
            this.connecting = false
            handleErrorToast(error)
            await this.updateComplete
            this._loginForm?.setMessage(
                'Unable to connect. Please try again.',
                'error'
            )
        }
    }

    protected async selfSign(
        networkId: string,
        clientId: string,
        clientSecret: string
    ): Promise<string> {
        const currentOrigin = await detectCurrentOrigin()
        const userClient = await createUserClient(
            await stateManager.accessToken.get(currentOrigin)
        )
        const { accessToken } = await userClient.request({
            method: 'selfSignedAccessToken',
            params: {
                networkId,
                clientId,
                clientSecret,
                ...(this.scopes.length > 0 && { scopes: this.scopes }),
            },
        })
        return accessToken
    }

    private async completeLogin(accessToken: string, networkId: string) {
        const currentOrigin = await detectCurrentOrigin()
        stateManager.expirationDate.set(
            jwtExpiresAt(accessToken).toISOString(),
            currentOrigin
        )
        await stateManager.accessToken.set(accessToken, currentOrigin)

        await addUserSession(accessToken, networkId, this.scopes)
        await redirectToIntendedOrDefault()
    }

    private async approveReview() {
        const review = this.pendingReview
        if (!review) return
        this.approving = true
        try {
            await this.completeLogin(review.accessToken, review.networkId)
        } catch (error) {
            this.pendingReview = undefined
            handleErrorToast(error)
            await this.updateComplete
            this._loginForm?.setMessage(
                'Unable to connect. Please try again.',
                'error'
            )
        } finally {
            this.approving = false
        }
    }

    // Nothing was stored yet, so dropping the token is enough
    private async denyReview() {
        this.pendingReview = undefined
        await this.updateComplete
        this._loginForm?.setMessage(
            'Connection cancelled. You can log in again.',
            'info'
        )
    }

    protected render() {
        if (this.pendingReview) {
            const { requested, granted, networkScopes, scopesSupport } =
                this.pendingReview
            return html`<wg-scope-review
                .origin=${this.origin}
                .requestedScopes=${requested}
                .grantedScopes=${granted}
                .networkScopes=${networkScopes ?? []}
                .scopesSupport=${scopesSupport}
                .busy=${this.approving}
                @scope-review-approve=${this.approveReview}
                @scope-review-deny=${this.denyReview}
            ></wg-scope-review>`
        }

        if (this.connecting) {
            return html`<wg-loading-state
                .text=${this.connectingMessage}
            ></wg-loading-state>`
        }

        if (!this.showForm) {
            return html`
                <user-ui-auth-redirect
                    @auth-settled=${this.handleAuthSettled}
                ></user-ui-auth-redirect>
                <wg-loading-state .text=${'Loading...'}></wg-loading-state>
            `
        }

        return html`
            <wg-login-form
                .networks=${this.networks}
                .idps=${this.idps}
                .loading=${this.loading}
                .connecting=${this.connecting}
                .scopes=${this.scopes}
                .origin=${this.origin}
                @login-connect=${this.handleConnect}
            ></wg-login-form>
        `
    }
}
