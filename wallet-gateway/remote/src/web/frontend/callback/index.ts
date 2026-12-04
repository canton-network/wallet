// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    fetchOidcDiscovery,
    jwtExpiresAt,
    jwtScopes,
    oidcTokenResponseSchema,
    parseIdpResponse,
} from '@canton-network/core-wallet-auth'
import {
    handleErrorToast,
    toRelHref,
} from '@canton-network/core-wallet-ui-components'
import { scopeReviewReasons } from '@canton-network/core-wallet-ui-components/logic'
import { LitElement, html } from 'lit'
import { customElement, state } from 'lit/decorators.js'

import { LOGIN_PAGE_REDIRECT } from '../constants.ts'
import { addUserSession, redirectToIntendedOrDefault } from '../index.ts'
import { detectCurrentOrigin } from '../listeners.ts'
import { setLocationHref } from '../navigation.ts'
import {
    takeOAuthRequestedScopes,
    type OAuthRequestedScopes,
} from '../oauth-scopes.ts'
import { stateManager } from '../state-manager.ts'

/** An issued access token waiting for the user's approval, before anything is stored or handed to the dApp */
interface PendingLogin {
    accessToken: string
    networkId: string
    origin: string
    scopes: OAuthRequestedScopes
    grantedScopes: string[]
}

@customElement('login-callback')
export class LoginCallback extends LitElement {
    @state() accessor hasError = false
    @state() accessor pendingReview: PendingLogin | undefined
    @state() accessor approving = false

    connectedCallback(): void {
        super.connectedCallback()
        void this.handleRedirect()
    }

    async handleRedirect() {
        try {
            const url = new URL(window.location.href)
            const code = url.searchParams.get('code')
            const encodedState = url.searchParams.get('state')

            if (!code || !encodedState) {
                throw new Error('Missing state or code in OAuth callback')
            }

            const state = JSON.parse(atob(encodedState))
            const pkceVerifier = sessionStorage.getItem(
                `oauth-pkce-${state.stateId}`
            )

            if (!pkceVerifier) {
                throw new Error(
                    'Missing PKCE verifier for OAuth callback state'
                )
            }

            sessionStorage.removeItem(`oauth-pkce-${state.stateId}`)

            const networkId = sessionStorage.getItem(
                `oauth-network-${state.stateId}`
            )
            if (!networkId) {
                throw new Error('Missing network for OAuth callback state')
            }
            sessionStorage.removeItem(`oauth-network-${state.stateId}`)
            const scopes = takeOAuthRequestedScopes(state.stateId)

            const config = await fetchOidcDiscovery(state.configUrl)
            if (!config.token_endpoint) {
                throw new Error('OIDC discovery document has no token_endpoint')
            }
            const redirectUri = new URL(
                toRelHref('/callback'),
                window.location.origin
            ).toString()

            const res = await fetch(config.token_endpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                    Accept: 'application/json',
                },
                body: new URLSearchParams({
                    grant_type: 'authorization_code',
                    code,
                    redirect_uri: redirectUri,
                    client_id: state.clientId,
                    audience: state.audience,
                    code_verifier: pkceVerifier,
                }),
            })

            if (!res.ok) {
                throw new Error(`OAuth token request failed: ${res.status}`)
            }
            const tokenResponse = parseIdpResponse(
                oidcTokenResponseSchema,
                await res.json(),
                'OAuth token response'
            )

            const login: PendingLogin = {
                accessToken: tokenResponse.access_token,
                networkId,
                origin: await detectCurrentOrigin(),
                scopes,
                grantedScopes: jwtScopes(tokenResponse.access_token),
            }

            // The identity provider may grant other scopes than requested
            const reviewReasons = scopeReviewReasons({
                requested: scopes.requested,
                granted: login.grantedScopes,
                networkScopes: scopes.network,
            })
            if (reviewReasons.length > 0) {
                this.pendingReview = login
                return
            }

            await this.completeLogin(login)
        } catch (error) {
            this.hasError = true
            handleErrorToast(error)
        }
    }

    private async completeLogin({
        accessToken,
        networkId,
        origin,
        scopes,
    }: PendingLogin) {
        stateManager.expirationDate.set(
            jwtExpiresAt(accessToken).toISOString(),
            origin
        )

        await stateManager.accessToken.set(accessToken, origin)

        // Pages behind the login need the network in the localStorage
        stateManager.networkId.set(networkId, origin)

        await addUserSession(accessToken, networkId, scopes.requested)
        await redirectToIntendedOrDefault()
    }

    private async approve() {
        if (!this.pendingReview) return
        this.approving = true
        try {
            await this.completeLogin(this.pendingReview)
        } catch (error) {
            this.pendingReview = undefined
            this.hasError = true
            handleErrorToast(error)
        } finally {
            this.approving = false
        }
    }

    // Nothing was stored yet, so dropping the token is enough
    private deny() {
        this.pendingReview = undefined
        setLocationHref(toRelHref(LOGIN_PAGE_REDIRECT))
    }

    render() {
        if (this.hasError) {
            return html`<wg-error-page
                title="Login failed"
                message="We could not complete your login. Return to network selection and try again."
                .backHref=${LOGIN_PAGE_REDIRECT}
            ></wg-error-page>`
        }

        if (this.pendingReview) {
            const { origin, scopes, grantedScopes } = this.pendingReview
            return html`<wg-scope-review
                .origin=${origin}
                .requestedScopes=${scopes.requested}
                .grantedScopes=${grantedScopes}
                .networkScopes=${scopes.network}
                .busy=${this.approving}
                @scope-review-approve=${this.approve}
                @scope-review-deny=${this.deny}
            ></wg-scope-review>`
        }

        return html`<wg-loading-state
            .text=${'Logging in...'}
        ></wg-loading-state>`
    }
}
