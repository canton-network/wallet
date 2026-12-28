// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type MockEventSourceInstance = {
    close: ReturnType<typeof vi.fn>
    addEventListener: (
        event: string,
        handler: (event: MessageEvent) => void
    ) => void
    onmessage: ((event: MessageEvent) => void) | null
    onerror: (() => void) | null
}

let eventSourceCtor: ReturnType<typeof vi.fn>
let eventSourceInstance: MockEventSourceInstance
let sseHandlers: Record<string, (event: MessageEvent) => void>
let sessionToken: string
let gatewayOrigin: string
let tokenCounter = 0

import { WalletEvent } from '@canton-network/core-types'

import { DappAsyncProvider } from './DappAsyncProvider.ts'

function emitSseEvent(eventName: string, data: unknown) {
    const handler = sseHandlers[eventName]
    if (!handler) throw new Error(`No SSE handler registered for ${eventName}`)

    handler({ data: JSON.stringify(data) } as MessageEvent)
}

function dispatchWindowMessage(data: unknown, origin: string) {
    window.dispatchEvent(new MessageEvent('message', { data, origin }))
}

function dispatchAuthSuccess(origin: string) {
    dispatchWindowMessage(
        {
            type: WalletEvent.SPLICE_WALLET_IDP_AUTH_SUCCESS,
            token: sessionToken,
            sessionId: 'session-1',
        },
        origin
    )
}

describe('DappAsyncProvider', () => {
    beforeEach(async () => {
        sseHandlers = {}
        tokenCounter += 1
        // Token needs to be unique per test to ensure new connections and event listeners are created.
        sessionToken = `authtoken-${tokenCounter}`
        // Providers from earlier tests keep listening, so a unique origin keeps trust isolated per test.
        gatewayOrigin = `http://gateway-${tokenCounter}.example.com`

        eventSourceInstance = {
            close: vi.fn(),
            addEventListener: (event, handler) => {
                sseHandlers[event] = handler
            },
            onmessage: null,
            onerror: null,
        }

        eventSourceCtor = vi.fn(function () {
            return eventSourceInstance as unknown as EventSource
        })

        vi.stubGlobal('EventSource', eventSourceCtor)
    })

    afterEach(() => {
        vi.restoreAllMocks()
        vi.unstubAllGlobals()
    })

    it('opens an EventSource with auth token query parameter', () => {
        new DappAsyncProvider('http://example.com', sessionToken)

        expect(eventSourceCtor).toHaveBeenCalledTimes(1)
        expect(eventSourceCtor).toHaveBeenCalledWith(
            `http://example.com/events?token=${sessionToken}`
        )

        expect(sseHandlers.accountsChanged).toEqual(expect.any(Function))
    })

    it('can mock an SSE event payload and forward it to provider listeners', () => {
        const provider = new DappAsyncProvider(
            'http://example.com',
            sessionToken
        )
        const accountsChangedListener = vi.fn()

        provider.on('accountsChanged', accountsChangedListener)

        emitSseEvent('accountsChanged', ['acc-1', 'acc-2'])

        expect(accountsChangedListener).toHaveBeenCalledTimes(1)
        expect(accountsChangedListener).toHaveBeenCalledWith('acc-1', 'acc-2')
    })

    it('can send a request and receive a response', async () => {
        const provider = new DappAsyncProvider(
            'http://example.com',
            sessionToken
        )

        provider.request = vi.fn().mockResolvedValue('response-value')

        const response = await provider.request({
            method: 'prepareExecute',
            params: { commands: [] },
        })

        expect(provider.request).toHaveBeenCalledTimes(1)
        expect(response).toBe('response-value')
    })

    it('closes and resets the connection on EventSource error', () => {
        new DappAsyncProvider('http://example.com', sessionToken)

        expect(eventSourceCtor).toHaveBeenCalledTimes(1)

        eventSourceInstance.onerror?.()

        expect(eventSourceInstance.close).toHaveBeenCalledTimes(1)

        new DappAsyncProvider('http://example.com', sessionToken)

        // The prior error should have nulled shared connection, so this creates a new SSE.
        expect(eventSourceCtor).toHaveBeenCalledTimes(2)
    })

    it('processes an auth success event from the gateway origin', async () => {
        const provider = new DappAsyncProvider(gatewayOrigin, sessionToken)

        const statusPayload = {
            session: {
                id: 'session-1',
            },
        }
        provider.request = vi.fn().mockResolvedValue(statusPayload)

        const statusListener = vi.fn()
        provider.on('statusChanged', statusListener)

        dispatchAuthSuccess(gatewayOrigin)

        await vi.waitFor(() => {
            expect(provider.request).toHaveBeenCalledWith({ method: 'status' })
            expect(statusListener).toHaveBeenCalledTimes(1)
            expect(statusListener).toHaveBeenCalledWith(statusPayload)
        })
    })

    it.each([
        ['connect', (userUrl: string) => ({ isConnected: false, userUrl })],
        ['status', (userUrl: string) => ({ provider: { userUrl } })],
    ] as const)(
        'trusts the origin of the userUrl returned by %s',
        async (method, toResult) => {
            const uiOrigin = `http://ui-${tokenCounter}.example.com`
            vi.stubGlobal(
                'fetch',
                vi.fn(async () =>
                    Response.json({
                        jsonrpc: '2.0',
                        id: 1,
                        result: toResult(`${uiOrigin}/login`),
                    })
                )
            )
            const provider = new DappAsyncProvider(gatewayOrigin)

            dispatchAuthSuccess(uiOrigin)
            expect(eventSourceCtor).not.toHaveBeenCalled()

            await provider.request({ method })
            dispatchAuthSuccess(uiOrigin)
            expect(eventSourceCtor).toHaveBeenCalledTimes(1)
        }
    )

    it('does not trust a userUrl found in ledger data', async () => {
        const uiOrigin = `http://ui-${tokenCounter}.example.com`
        vi.stubGlobal(
            'fetch',
            vi.fn(async () =>
                Response.json({
                    jsonrpc: '2.0',
                    id: 1,
                    result: { userUrl: `${uiOrigin}/login`, provider: null },
                })
            )
        )
        const provider = new DappAsyncProvider(gatewayOrigin)

        await provider.request({
            method: 'ledgerApi',
            params: { requestMethod: 'get', resource: '/v2/version' },
        })
        dispatchAuthSuccess(uiOrigin)

        expect(eventSourceCtor).not.toHaveBeenCalled()
    })

    it('ignores an auth success event from an untrusted origin, even after an ACK', () => {
        const provider = new DappAsyncProvider(gatewayOrigin)
        provider.request = vi.fn()
        const untrustedOrigin = `http://untrusted-${tokenCounter}.example.com`

        dispatchWindowMessage(
            {
                type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN_ACK,
                origin: untrustedOrigin,
            },
            untrustedOrigin
        )
        dispatchAuthSuccess(untrustedOrigin)

        expect(provider.request).not.toHaveBeenCalled()
        expect(eventSourceCtor).not.toHaveBeenCalled()
    })
})
