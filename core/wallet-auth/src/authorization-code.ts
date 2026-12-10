// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { base64url } from 'jose'

import {
    oauthTokenResponseSchema,
    parseIdpResponse,
    tokenEndpointError,
} from './auth-utils.ts'
import type { OAuthPrompt } from './config/schema.ts'

const PKCE_VERIFIER_BYTES = 64

/**
 * A PKCE code verifier and its S256 challenge.
 * https://datatracker.ietf.org/doc/html/rfc7636#section-4.1
 */
export async function createPkcePair(): Promise<{
    verifier: string
    challenge: string
}> {
    const verifier = base64url.encode(
        crypto.getRandomValues(new Uint8Array(PKCE_VERIFIER_BYTES))
    )
    const digest = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(verifier)
    )
    return { verifier, challenge: base64url.encode(new Uint8Array(digest)) }
}

export interface AuthorizationRequest {
    clientId: string
    redirectUri: string
    scope: string | undefined
    audience: string | undefined
    prompt: OAuthPrompt | undefined
    state: string
    codeChallenge: string
}

/**
 * The URL that starts the authorization code flow with PKCE. Unset or empty
 * values are left out, and query parameters already on the endpoint are kept.
 * https://datatracker.ietf.org/doc/html/rfc6749#section-4.1.1
 */
export function authorizationUrl(
    authorizationEndpoint: string,
    request: AuthorizationRequest
): string {
    const url = new URL(authorizationEndpoint)
    const params = {
        response_type: 'code',
        client_id: request.clientId,
        redirect_uri: request.redirectUri,
        scope: request.scope,
        audience: request.audience,
        prompt: request.prompt,
        state: request.state,
        nonce: crypto.randomUUID(),
        code_challenge: request.codeChallenge,
        code_challenge_method: 'S256',
    }
    for (const [name, value] of Object.entries(params)) {
        if (value) url.searchParams.set(name, value)
    }
    return url.toString()
}

export interface AuthorizationCodeExchange {
    code: string
    redirectUri: string
    clientId: string
    audience: string | undefined
    codeVerifier: string
}

/**
 * Exchanges an authorization code for an access token.
 * https://datatracker.ietf.org/doc/html/rfc6749#section-4.1.3
 */
export async function exchangeAuthorizationCode(
    tokenEndpoint: string,
    exchange: AuthorizationCodeExchange
): Promise<string> {
    const body = new URLSearchParams({
        grant_type: 'authorization_code',
        code: exchange.code,
        redirect_uri: exchange.redirectUri,
        client_id: exchange.clientId,
        code_verifier: exchange.codeVerifier,
    })
    if (exchange.audience) body.set('audience', exchange.audience)

    const res = await fetch(tokenEndpoint, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json',
        },
        body,
    })
    if (!res.ok) throw await tokenEndpointError(res)

    return parseIdpResponse(
        oauthTokenResponseSchema,
        await res.json(),
        'OAuth token response'
    ).access_token
}
