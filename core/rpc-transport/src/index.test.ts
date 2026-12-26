// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { errorCodes, JsonRpcError } from '@canton-network/core-rpc-errors'
import type { JsonRpcRequest } from '@canton-network/core-types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
    CallbackTransport,
    HttpTransport,
    jsonRpcRequest,
    jsonRpcResponse,
    type NotificationHandler,
} from './index.ts'

describe('jsonRpc helpers', () => {
    it('builds request and response envelopes', () => {
        expect(jsonRpcRequest('1', { method: 'isConnected' })).toEqual({
            jsonrpc: '2.0',
            id: '1',
            method: 'isConnected',
        })
        expect(jsonRpcResponse('1', { result: { isConnected: true } })).toEqual(
            {
                jsonrpc: '2.0',
                id: '1',
                result: { isConnected: true },
            }
        )
    })
})

describe('HttpTransport', () => {
    let fetchMock: ReturnType<typeof vi.fn>
    const url = new URL('https://wallet.example/rpc')

    beforeEach(() => {
        fetchMock = vi.fn()
        vi.stubGlobal('fetch', fetchMock)
    })

    afterEach(() => {
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
    })

    it('sets authorization header when an access token is provided', async () => {
        fetchMock.mockResolvedValue(
            new Response(JSON.stringify({ result: 'ok' }), {
                headers: { 'Content-Type': 'application/json' },
            })
        )

        await expect(
            new HttpTransport(url, 'token').submit({ method: 'ledgerApi' })
        ).resolves.toEqual({ result: 'ok' })

        const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
        expect(init.method).toBe('POST')
        expect(new Headers(init.headers).get('Authorization')).toBe(
            'Bearer token'
        )

        fetchMock.mockResolvedValue(
            new Response(JSON.stringify({ result: 'ok' }), {
                headers: { 'Content-Type': 'application/json' },
            })
        )
        await new HttpTransport(url).submit({ method: 'ledgerApi' })
        const [, noAuthInit] = fetchMock.mock.calls[1] as [string, RequestInit]
        expect(new Headers(noAuthInit.headers).get('Authorization')).toBeNull()
    })

    it('returns parsed success results', async () => {
        fetchMock.mockResolvedValue(
            new Response(JSON.stringify({ result: { isConnected: true } }), {
                headers: { 'Content-Type': 'application/json' },
            })
        )

        await expect(
            new HttpTransport(url).submit({ method: 'isConnected' })
        ).resolves.toEqual({ result: { isConnected: true } })
    })

    it.each([
        [500, errorCodes.rpc.internal],
        [400, errorCodes.rpc.invalidRequest],
        [401, errorCodes.provider.unauthorized],
        [403, errorCodes.provider.unauthorized],
        [404, errorCodes.rpc.resourceNotFound],
        [413, errorCodes.rpc.limitExceeded],
        [429, errorCodes.rpc.limitExceeded],
        [408, errorCodes.rpc.resourceUnavailable],
        [502, errorCodes.rpc.resourceUnavailable],
        [503, errorCodes.rpc.resourceUnavailable],
        [504, errorCodes.rpc.resourceUnavailable],
    ])(
        'maps HTTP %i without a JSON-RPC body to code %i',
        async (status, code) => {
            fetchMock.mockResolvedValue(new Response('body', { status }))

            const pending = new HttpTransport(url).submit({
                method: 'isConnected',
            })
            await expect(pending).rejects.toBeInstanceOf(JsonRpcError)
            await expect(pending).rejects.toMatchObject({
                code,
                message: `HTTP ${status}`,
                data: { status, body: 'body' },
            })
        }
    )

    it('throws network failures as resource unavailable JSON-RPC errors', async () => {
        const networkError = new TypeError('Failed to fetch')
        fetchMock.mockRejectedValue(networkError)

        const pending = new HttpTransport(url).submit({ method: 'isConnected' })
        await expect(pending).rejects.toBeInstanceOf(JsonRpcError)
        await expect(pending).rejects.toMatchObject({
            code: errorCodes.rpc.resourceUnavailable,
            message: networkError.message,
        })
        await expect(pending).rejects.toHaveProperty('data', {
            cause: networkError,
        })
    })

    it.each([400, 200])(
        'throws JSON-RPC error bodies as JSON-RPC errors (HTTP %i)',
        async (status) => {
            fetchMock.mockResolvedValue(
                new Response(
                    JSON.stringify({
                        jsonrpc: '2.0',
                        id: '1',
                        error: { code: 4100, message: 'Unauthorized' },
                    }),
                    { status }
                )
            )

            const pending = new HttpTransport(url).submit({
                method: 'isConnected',
            })
            await expect(pending).rejects.toBeInstanceOf(JsonRpcError)
            await expect(pending).rejects.toMatchObject({
                code: 4100,
                message: 'Unauthorized',
            })
        }
    )
})

describe('CallbackTransport', () => {
    const subscribe = () => () => {}

    it('sends a JSON-RPC request and resolves with its result', async () => {
        const request = vi.fn(async ({ id }: JsonRpcRequest) =>
            jsonRpcResponse(id ?? null, { result: { accounts: [] } })
        )

        await expect(
            new CallbackTransport({ request, subscribe }).submit({
                method: 'listAccounts',
            })
        ).resolves.toEqual({ result: { accounts: [] } })
        expect(request).toHaveBeenCalledWith({
            jsonrpc: '2.0',
            id: expect.any(String),
            method: 'listAccounts',
        })
    })

    it("rejects with the wallet's error", async () => {
        const transport = new CallbackTransport({
            subscribe,
            request: async ({ id }) =>
                jsonRpcResponse(id ?? null, {
                    error: { code: -32601, message: 'Method not found' },
                }),
        })

        const error = await transport
            .submit({ method: 'nope' })
            .catch((e: unknown) => e)
        expect(error).toBeInstanceOf(JsonRpcError)
        expect(error).toMatchObject({ code: errorCodes.rpc.methodNotFound })
    })

    it('rejects as unavailable when the wallet is unreachable', async () => {
        const transport = new CallbackTransport({
            subscribe,
            request: async () => {
                throw new Error('Extension context invalidated.')
            },
        })

        await expect(
            transport.submit({ method: 'status' })
        ).rejects.toMatchObject({
            code: errorCodes.rpc.resourceUnavailable,
            message: 'Extension context invalidated.',
        })
    })

    it('keeps a JsonRpcError the callback rejects with', async () => {
        const transport = new CallbackTransport({
            subscribe,
            request: async () => {
                throw new JsonRpcError(errorCodes.provider.unauthorized, 'No')
            },
        })

        await expect(
            transport.submit({ method: 'status' })
        ).rejects.toMatchObject({ code: errorCodes.provider.unauthorized })
    })

    it('keeps the code of a JSON-RPC error from another copy of rpc-errors', async () => {
        const transport = new CallbackTransport({
            subscribe,
            request: async () => {
                throw { code: errorCodes.provider.unauthorized, message: 'No' }
            },
        })

        const error = await transport
            .submit({ method: 'status' })
            .catch((e: unknown) => e)

        expect(error).toBeInstanceOf(JsonRpcError)
        expect(error).toMatchObject({
            code: errorCodes.provider.unauthorized,
            message: 'No',
        })
    })

    it('rejects as unavailable when the wallet sends no response', async () => {
        const transport = new CallbackTransport({
            subscribe,
            request: async () => undefined,
        })

        await expect(
            transport.submit({ method: 'status' })
        ).rejects.toMatchObject({ code: errorCodes.rpc.resourceUnavailable })
    })

    it('resolves with a null result', async () => {
        const transport = new CallbackTransport({
            subscribe,
            request: async ({ id }) =>
                jsonRpcResponse(id ?? null, { result: null }),
        })

        await expect(
            transport.submit({ method: 'disconnect' })
        ).resolves.toEqual({ result: null })
    })

    it.each([
        ['a bare result', { accounts: [] }],
        ['an unrelated message', { ok: true }],
        ['a response without result', { jsonrpc: '2.0', id: '1' }],
        ['a malformed error', { jsonrpc: '2.0', id: '1', error: 'nope' }],
        ['a string', 'ok'],
        ['a number', 0],
    ])('rejects %s as an invalid response', async (_, response) => {
        const transport = new CallbackTransport({
            subscribe,
            request: async () => response as never,
        })

        await expect(
            transport.submit({ method: 'listAccounts' })
        ).rejects.toMatchObject({
            code: errorCodes.rpc.internal,
            message: 'The wallet sent an invalid response',
            data: { response },
        })
    })

    it('subscribes through the callback', () => {
        const unsubscribe = vi.fn()
        const subscribe = vi.fn(() => unsubscribe)
        const transport = new CallbackTransport({
            request: vi.fn(),
            subscribe,
        })
        const handler = vi.fn()

        transport.onNotification(handler)()

        expect(subscribe).toHaveBeenCalledWith(handler)
        expect(unsubscribe).toHaveBeenCalledOnce()
    })

    it('calls the subscribe callback on its options', () => {
        const options = {
            request: vi.fn(),
            handlers: [] as NotificationHandler[],
            subscribe(handler: NotificationHandler) {
                this.handlers.push(handler)
                return () => {}
            },
        }
        const handler = vi.fn()

        new CallbackTransport(options).onNotification(handler)

        expect(options.handlers).toEqual([handler])
    })
})
