// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    authorizationUrl,
    createPkcePair,
    exchangeAuthorizationCode,
    fetchOidcDiscovery,
    type OAuthPrompt,
} from '@canton-network/core-wallet-auth'
import { getLogger } from '@logtape/logtape'
import { browser } from 'wxt/browser'

import { AuthErrorName } from '@/shared/auth-protocol.ts'
const logger = getLogger(['wallet-extension', 'oauth'])

export class SignInFailedError extends Error {
    constructor(message: string, options?: ErrorOptions) {
        super(message, options)
        this.name = AuthErrorName.SignInFailed
    }
}

export interface AuthorizationCodeParams {
    /** The IdP's OIDC discovery document URL. */
    configUrl: string
    clientId: string
    scope: string
    audience: string
    prompt: OAuthPrompt | undefined
}

/**
 * Runs the OAuth authorization code flow with PKCE in a browser-managed
 * sign-in window and resolves to the access token.
 *
 * The verifier and `state` stay in this call's memory, so nothing outlives
 * it. The redirect URI is `browser.identity.getRedirectURL()`
 * (`https://<id>.chromiumapp.org/` in Chrome), which the IdP must allow for
 * the client.
 */
export async function signInWithAuthorizationCode({
    configUrl,
    clientId,
    scope,
    audience,
    prompt,
}: AuthorizationCodeParams): Promise<string> {
    const config = await fetchOidcDiscovery(configUrl)
    if (!config.authorization_endpoint || !config.token_endpoint) {
        throw new Error(
            'OIDC discovery document has no authorization_endpoint or token_endpoint'
        )
    }

    const redirectUri = browser.identity.getRedirectURL()
    const state = crypto.randomUUID()
    const { verifier, challenge } = await createPkcePair()

    const url = authorizationUrl(config.authorization_endpoint, {
        clientId,
        redirectUri,
        scope,
        audience,
        prompt,
        state,
        codeChallenge: challenge,
    })

    logger.debug('Launching auth flow', { url, redirectUri })

    let callbackUrl: string | undefined
    try {
        callbackUrl = await browser.identity.launchWebAuthFlow({
            url,
            interactive: true,
        })
    } catch (error) {
        // Closing the window lands here too.
        logger.error('Sign-in was cancelled or failed.', { error })
        throw new SignInFailedError('Sign-in was cancelled or failed.', {
            cause: error,
        })
    }
    if (!callbackUrl) {
        throw new SignInFailedError('Sign-in returned no callback URL.')
    }

    const callback = new URL(callbackUrl).searchParams
    const idpError = callback.get('error')
    if (idpError) {
        throw new SignInFailedError(
            `The identity provider refused the sign-in: ${idpError}`
        )
    }
    if (callback.get('state') !== state) {
        throw new SignInFailedError('Sign-in callback state does not match.')
    }
    const code = callback.get('code')
    if (!code) {
        throw new SignInFailedError('Sign-in callback has no code.')
    }

    return exchangeAuthorizationCode(config.token_endpoint, {
        code,
        redirectUri,
        clientId,
        audience,
        codeVerifier: verifier,
    })
}
