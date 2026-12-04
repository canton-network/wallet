// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    fetchOidcDiscovery,
    jwtExpiresAt,
    oidcTokenResponseSchema,
    parseIdpResponse,
} from '@canton-network/core-wallet-auth'
import {
    handleErrorToast,
    toRelHref,
} from '@canton-network/core-wallet-ui-components'
import { LitElement, html } from 'lit'
import { customElement, state } from 'lit/decorators.js'

import { LOGIN_PAGE_REDIRECT } from '../constants.ts'
import { addUserSession, redirectToIntendedOrDefault } from '../index.ts'
import { detectCurrentOrigin } from '../listeners.ts'
import { setLocationHref } from '../navigation.ts'
import { takeOAuthRequestedScopes } from '../oauth-scopes.ts'
import { pendingScopeReview, type PendingScopeReview } from '../scope-review.ts'
import { stateManager } from '../state-manager.ts'

@customElement('login-callback')
export class LoginCallback extends LitElement {
    @state() accessor hasError = false
    // Issued access token waiting for the user to approve the access it gives the dApp
    @state() accessor pendingReview: PendingScopeReview | undefined
    @state() accessor approving = false

    private origin = ''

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
            const { requested, networkScope } = takeOAuthRequestedScopes(
                state.stateId
            )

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

            this.origin = await detectCurrentOrigin()
            const accessToken = tokenResponse.access_token
            // The identity provider may grant other scopes than requested
            const review = await pendingScopeReview({
                accessToken,
                networkId,
                requested,
                networkScope,
            })
            if (review) {
                this.pendingReview = review
                return
            }

            await this.completeLogin({ accessToken, networkId, requested })
        } catch (error) {
            this.hasError = true
            handleErrorToast(error)
        }
    }

    private async completeLogin({
        accessToken,
        networkId,
        requested,
    }: Pick<PendingScopeReview, 'accessToken' | 'networkId' | 'requested'>) {
        stateManager.expirationDate.set(
            jwtExpiresAt(accessToken).toISOString(),
            this.origin
        )

        await stateManager.accessToken.set(accessToken, this.origin)

        // Pages behind the login need the network in the localStorage
        stateManager.networkId.set(networkId, this.origin)

        await addUserSession(accessToken, networkId, requested)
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
            const { requested, granted, networkScopes, scopesSupport } =
                this.pendingReview
            return html`<wg-scope-review
                .origin=${this.origin}
                .requestedScopes=${requested}
                .grantedScopes=${granted}
                .networkScopes=${networkScopes ?? []}
                .scopesSupport=${scopesSupport}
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
