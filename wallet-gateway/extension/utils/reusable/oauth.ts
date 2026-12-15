// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    authorizationUrl,
    createPkcePair,
    exchangeAuthorizationCode,
    fetchOidcDiscovery,
    type OAuthPrompt,
} from '@canton-network/core-wallet-auth'

interface OAuthAuthorizeParams {
    configUrl: string
    clientId: string
    audience: string | undefined
    redirectUri: string
    scope: string | undefined
    prompt: OAuthPrompt | undefined
}

export const buildAuthorization = async (
    params: OAuthAuthorizeParams
): Promise<string> => {
    const { configUrl, clientId, audience, scope, redirectUri, prompt } = params

    const config = await fetchOidcDiscovery(configUrl)
    if (!config.authorization_endpoint) {
        throw new Error('OIDC discovery document has no authorization_endpoint')
    }

    const statePayload = {
        configUrl,
        clientId,
        audience,
        stateId: crypto.randomUUID(),
    }

    const { verifier, challenge } = await createPkcePair()
    sessionStorage.setItem(`oauth-pkce-${statePayload.stateId}`, verifier)

    return authorizationUrl(config.authorization_endpoint, {
        clientId,
        redirectUri,
        scope,
        audience,
        prompt,
        state: btoa(JSON.stringify(statePayload)),
        codeChallenge: challenge,
    })
}

export const fetchToken = async (
    callbackUri: string | undefined,
    redirectUri: string
): Promise<string> => {
    if (!callbackUri) {
        throw new Error('Missing callback URI')
    }

    const url = new URL(callbackUri)
    const code = url.searchParams.get('code')
    const encodedState = url.searchParams.get('state')

    if (!code || !encodedState) {
        throw new Error('Missing state or code')
    }

    const state = JSON.parse(atob(encodedState))
    const pkceVerifier = sessionStorage.getItem(`oauth-pkce-${state.stateId}`)

    if (!pkceVerifier) {
        throw new Error('Missing PKCE verifier for OAuth callback state')
    }

    sessionStorage.removeItem(`oauth-pkce-${state.stateId}`)

    const config = await fetchOidcDiscovery(state.configUrl)
    if (!config.token_endpoint) {
        throw new Error('OIDC discovery document has no token_endpoint')
    }

    return exchangeAuthorizationCode(config.token_endpoint, {
        code,
        redirectUri,
        clientId: state.clientId,
        audience: state.audience,
        codeVerifier: pkceVerifier,
    })
}
