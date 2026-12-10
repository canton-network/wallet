// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { base64url } from 'jose'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
    authorizationUrl,
    createPkcePair,
    exchangeAuthorizationCode,
    type AuthorizationCodeExchange,
    type AuthorizationRequest,
} from './authorization-code.ts'

describe('createPkcePair', () => {
    it('derives the challenge from the verifier with S256', async () => {
        const { verifier, challenge } = await createPkcePair()

        const digest = await crypto.subtle.digest(
            'SHA-256',
            new TextEncoder().encode(verifier)
        )
        expect(challenge).toBe(base64url.encode(new Uint8Array(digest)))
    })
})

describe('authorizationUrl', () => {
    const request: AuthorizationRequest = {
        clientId: 'the-client',
        redirectUri: 'https://wallet.example/callback',
        scope: 'openid',
        audience: 'the-audience',
        prompt: 'login',
        state: 'the-state',
        codeChallenge: 'the-challenge',
    }

    it('builds an authorization code request with PKCE', () => {
        const url = new URL(
            authorizationUrl('https://idp.example/authorize', request)
        )

        expect(url.origin + url.pathname).toBe('https://idp.example/authorize')
        expect(Object.fromEntries(url.searchParams)).toEqual({
            response_type: 'code',
            client_id: 'the-client',
            redirect_uri: 'https://wallet.example/callback',
            scope: 'openid',
            audience: 'the-audience',
            prompt: 'login',
            state: 'the-state',
            nonce: expect.any(String),
            code_challenge: 'the-challenge',
            code_challenge_method: 'S256',
        })
    })

    it.each([undefined, ''])(
        'leaves out scope and audience when they are %j',
        (value) => {
            const url = new URL(
                authorizationUrl('https://idp.example/authorize', {
                    ...request,
                    scope: value,
                    audience: value,
                })
            )

            expect(url.searchParams.has('scope')).toBe(false)
            expect(url.searchParams.has('audience')).toBe(false)
        }
    )

    it('leaves out an unset prompt', () => {
        const url = new URL(
            authorizationUrl('https://idp.example/authorize', {
                ...request,
                prompt: undefined,
            })
        )

        expect(url.searchParams.has('prompt')).toBe(false)
    })

    it('keeps query parameters already on the endpoint', () => {
        const url = new URL(
            authorizationUrl('https://idp.example/authorize?tenant=a', request)
        )

        expect(url.searchParams.get('tenant')).toBe('a')
    })
})

describe('exchangeAuthorizationCode', () => {
    const exchange: AuthorizationCodeExchange = {
        code: 'the-code',
        redirectUri: 'https://wallet.example/callback',
        clientId: 'the-client',
        audience: 'the-audience',
        codeVerifier: 'the-verifier',
    }
    const fetchMock = vi.fn()

    beforeEach(() => {
        vi.stubGlobal('fetch', fetchMock)
    })

    afterEach(() => {
        fetchMock.mockReset()
        vi.unstubAllGlobals()
    })

    const sentBody = () =>
        Object.fromEntries(
            new URLSearchParams(fetchMock.mock.calls[0]![1].body)
        )

    it('exchanges the code for an access token', async () => {
        fetchMock.mockResolvedValue(
            Response.json({ access_token: 'the-token' })
        )

        await expect(
            exchangeAuthorizationCode('https://idp.example/token', exchange)
        ).resolves.toBe('the-token')

        expect(fetchMock.mock.calls[0]![0]).toBe('https://idp.example/token')
        expect(sentBody()).toEqual({
            grant_type: 'authorization_code',
            code: 'the-code',
            redirect_uri: 'https://wallet.example/callback',
            client_id: 'the-client',
            audience: 'the-audience',
            code_verifier: 'the-verifier',
        })
    })

    it.each([undefined, ''])(
        'leaves out the audience when it is %j',
        async (audience) => {
            fetchMock.mockResolvedValue(
                Response.json({ access_token: 'the-token' })
            )

            await exchangeAuthorizationCode('https://idp.example/token', {
                ...exchange,
                audience,
            })

            expect(sentBody()).not.toHaveProperty('audience')
        }
    )

    it("fails with the IdP's error when it rejects the code", async () => {
        fetchMock.mockResolvedValue(
            Response.json(
                {
                    error: 'invalid_grant',
                    error_description: 'the description',
                },
                { status: 400 }
            )
        )

        const error = await exchangeAuthorizationCode(
            'https://idp.example/token',
            exchange
        ).catch((e: unknown) => e)

        expect(error).toBeInstanceOf(Error)
        expect((error as Error).message).toContain('400')
        expect((error as Error).message).toContain('invalid_grant')
        expect((error as Error).message).toContain('the description')
    })
})
