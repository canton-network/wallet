// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type MockEventSourceInstance = {
    url: string
    readyState: number
    close: ReturnType<typeof vi.fn>
    addEventListener: (
        event: string,
        handler: (event: MessageEvent) => void
    ) => void
    onmessage: ((event: MessageEvent) => void) | null
    onerror: (() => void) | null
    onopen: (() => void) | null
    handlers: Record<string, (event: MessageEvent) => void>
}

let eventSourceCtor: ReturnType<typeof vi.fn>
let eventSourceInstance: MockEventSourceInstance
let eventSourceInstances: MockEventSourceInstance[]
let sseHandlers: Record<string, (event: MessageEvent) => void>
let sessionToken: string
let tokenCounter = 0

import { WalletEvent } from '@canton-network/core-types'

import { DappAsyncProvider } from './DappAsyncProvider.ts'
import { STREAM_STATUS_EVENT } from './gateway-sse.ts'

function emitSseEvent(eventName: string, data: unknown, lastEventId = '') {
    const handler = sseHandlers[eventName]
    if (!handler) throw new Error(`No SSE handler registered for ${eventName}`)

    handler({ data: JSON.stringify(data), lastEventId } as MessageEvent)
}

function failSocket(readyState = 0) {
    eventSourceInstance.readyState = readyState
    eventSourceInstance.onerror?.()
}

describe('DappAsyncProvider', () => {
    beforeEach(async () => {
        tokenCounter += 1
        // Token needs to be unique per test to ensure new connections and event listeners are created.
        sessionToken = `authtoken-${tokenCounter}`
        eventSourceInstances = []

        eventSourceCtor = vi.fn(function (url: string) {
            const handlers: Record<string, (event: MessageEvent) => void> = {}
            eventSourceInstance = {
                url,
                readyState: 0,
                close: vi.fn(),
                addEventListener: (event, handler) => {
                    handlers[event] = handler
                },
                onmessage: null,
                onerror: null,
                onopen: null,
                handlers,
            }
            sseHandlers = handlers
            eventSourceInstances.push(eventSourceInstance)
            return eventSourceInstance as unknown as EventSource
        })

        vi.stubGlobal('EventSource', eventSourceCtor)
    })

    afterEach(() => {
        vi.useRealTimers()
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

    it('reopens the stream after an error and keeps the listeners', () => {
        vi.useFakeTimers()
        const provider = new DappAsyncProvider(
            'http://example.com',
            sessionToken
        )
        const txListener = vi.fn()
        const streamListener = vi.fn()
        const statusListener = vi.fn()
        provider.on('txChanged', txListener)
        provider.on(STREAM_STATUS_EVENT, streamListener)
        provider.on('statusChanged', statusListener)

        const first = eventSourceInstance
        first.onopen?.()
        failSocket()

        expect(first.close).toHaveBeenCalledTimes(1)
        expect(streamListener).toHaveBeenCalledWith({
            connected: false,
            reconnecting: true,
        })

        vi.advanceTimersByTime(999)
        expect(eventSourceCtor).toHaveBeenCalledTimes(1)
        vi.advanceTimersByTime(1)
        expect(eventSourceCtor).toHaveBeenCalledTimes(2)

        eventSourceInstance.onopen?.()
        expect(streamListener).toHaveBeenLastCalledWith({
            connected: true,
            reconnecting: false,
        })

        emitSseEvent('txChanged', [{ status: 'executed' }])
        expect(txListener).toHaveBeenCalledWith({ status: 'executed' })
        // losing the socket is not a wallet disconnect
        expect(statusListener).not.toHaveBeenCalled()
    })

    it('ignores events from a socket it already dropped', () => {
        vi.useFakeTimers()
        const provider = new DappAsyncProvider(
            'http://example.com',
            sessionToken
        )
        const txListener = vi.fn()
        provider.on('txChanged', txListener)

        const deadHandlers = sseHandlers
        failSocket()
        vi.advanceTimersByTime(1_000)

        deadHandlers.txChanged?.({
            data: '[{}]',
            lastEventId: '',
        } as MessageEvent)
        expect(txListener).not.toHaveBeenCalled()
    })

    it('backs off exponentially up to 30 seconds between attempts', () => {
        vi.useFakeTimers()
        new DappAsyncProvider('http://example.com', sessionToken)

        const delays = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000]
        for (const [attempt, delay] of delays.entries()) {
            failSocket()
            vi.advanceTimersByTime(delay - 1)
            expect(eventSourceCtor).toHaveBeenCalledTimes(attempt + 1)
            vi.advanceTimersByTime(1)
            expect(eventSourceCtor).toHaveBeenCalledTimes(attempt + 2)
        }

        // a successful open resets the backoff
        eventSourceInstance.onopen?.()
        failSocket()
        vi.advanceTimersByTime(1_000)
        expect(eventSourceCtor).toHaveBeenCalledTimes(delays.length + 2)
    })

    it('sends the last seen event id when it reopens', () => {
        vi.useFakeTimers()
        new DappAsyncProvider('http://example.com', sessionToken)

        emitSseEvent('txChanged', [{}], '7')
        emitSseEvent('accountsChanged', [[]], '8')
        failSocket()
        vi.advanceTimersByTime(1_000)

        expect(eventSourceInstance.url).toBe(
            `http://example.com/events?token=${sessionToken}&lastEventId=8`
        )
    })

    it('does not reconnect after the gateway ends the session', () => {
        vi.useFakeTimers()
        new DappAsyncProvider('http://example.com', sessionToken)

        const socket = eventSourceInstance
        socket.onopen?.()
        sseHandlers.sessionEnded?.({ data: '[]' } as MessageEvent)
        expect(socket.close).toHaveBeenCalledTimes(1)

        socket.onerror?.()
        vi.advanceTimersByTime(60_000)
        expect(eventSourceCtor).toHaveBeenCalledTimes(1)
    })

    it('gives up when the gateway keeps refusing the stream', () => {
        vi.useFakeTimers()
        const provider = new DappAsyncProvider(
            'http://example.com',
            sessionToken
        )
        const streamListener = vi.fn()
        provider.on(STREAM_STATUS_EVENT, streamListener)

        // EventSource closes without opening when the response is e.g. a 401
        failSocket(2)
        vi.advanceTimersByTime(1_000)
        failSocket(2)
        vi.advanceTimersByTime(2_000)
        failSocket(2)
        vi.advanceTimersByTime(60_000)

        expect(eventSourceCtor).toHaveBeenCalledTimes(3)
        expect(streamListener).toHaveBeenLastCalledWith({
            connected: false,
            reconnecting: false,
        })
    })

    it('resolves the stream credential before every open', async () => {
        vi.useFakeTimers()
        let ticket = 0
        const resolveStreamCredential = vi.fn(async () => `ticket-${++ticket}`)
        const provider = new DappAsyncProvider(
            'http://example.com',
            sessionToken,
            { resolveStreamCredential }
        )
        const txListener = vi.fn()
        provider.on('txChanged', txListener)

        await vi.waitFor(() => expect(eventSourceCtor).toHaveBeenCalledTimes(1))
        expect(eventSourceInstance.url).toBe(
            'http://example.com/events?token=ticket-1'
        )

        // same endpoint and session token: the stream is shared, even though
        // the credential would be different
        new DappAsyncProvider('http://example.com', sessionToken, {
            resolveStreamCredential,
        })
        expect(resolveStreamCredential).toHaveBeenCalledTimes(1)

        failSocket()
        await vi.advanceTimersByTimeAsync(1_000)
        expect(resolveStreamCredential).toHaveBeenCalledTimes(2)
        expect(eventSourceInstance.url).toBe(
            'http://example.com/events?token=ticket-2'
        )

        emitSseEvent('txChanged', [{ id: 1 }])
        expect(txListener).toHaveBeenCalledWith({ id: 1 })
    })

    it('does not open a stale stream after the session changed', async () => {
        let release: (credential: string) => void = () => {}
        const resolveStreamCredential = () =>
            new Promise<string>((resolve) => {
                release = resolve
            })
        new DappAsyncProvider('http://example.com', sessionToken, {
            resolveStreamCredential,
        })

        new DappAsyncProvider('http://example.com', `${sessionToken}-next`)
        expect(eventSourceCtor).toHaveBeenCalledTimes(1)

        release('late-ticket')
        await Promise.resolve()
        await Promise.resolve()

        expect(eventSourceCtor).toHaveBeenCalledTimes(1)
        expect(eventSourceInstance.url).toBe(
            `http://example.com/events?token=${sessionToken}-next`
        )
    })

    it('reports a lost stream once per outage and not on the first open', () => {
        vi.useFakeTimers()
        const provider = new DappAsyncProvider(
            'http://example.com',
            sessionToken
        )
        const streamListener = vi.fn()
        provider.on(STREAM_STATUS_EVENT, streamListener)

        eventSourceInstance.onopen?.()
        expect(streamListener).not.toHaveBeenCalled()

        // three failed attempts in a row are still one outage
        failSocket()
        vi.advanceTimersByTime(1_000)
        failSocket()
        vi.advanceTimersByTime(2_000)
        failSocket()
        vi.advanceTimersByTime(4_000)
        eventSourceInstance.onopen?.()

        expect(streamListener.mock.calls).toEqual([
            [{ connected: false, reconnecting: true }],
            [{ connected: true, reconnecting: false }],
        ])
    })

    it('retries when the stream credential cannot be resolved', async () => {
        vi.useFakeTimers()
        vi.spyOn(console, 'error').mockImplementation(() => {})
        const resolveStreamCredential = vi
            .fn<() => Promise<string>>()
            .mockRejectedValueOnce(new Error('ticket endpoint down'))
            .mockResolvedValue('ticket')
        const provider = new DappAsyncProvider(
            'http://example.com',
            sessionToken,
            { resolveStreamCredential }
        )
        const streamListener = vi.fn()
        provider.on(STREAM_STATUS_EVENT, streamListener)

        await vi.advanceTimersByTimeAsync(0)
        expect(eventSourceCtor).not.toHaveBeenCalled()
        expect(streamListener).toHaveBeenCalledWith({
            connected: false,
            reconnecting: true,
        })

        await vi.advanceTimersByTimeAsync(1_000)
        expect(eventSourceCtor).toHaveBeenCalledTimes(1)
        expect(eventSourceInstance.url).toBe(
            'http://example.com/events?token=ticket'
        )
    })

    it('tries again with the same listeners after it gave up', () => {
        vi.useFakeTimers()
        const provider = new DappAsyncProvider(
            'http://example.com',
            sessionToken
        )
        const txListener = vi.fn()
        provider.on('txChanged', txListener)

        failSocket(2)
        vi.advanceTimersByTime(1_000)
        failSocket(2)
        vi.advanceTimersByTime(2_000)
        failSocket(2)
        expect(eventSourceCtor).toHaveBeenCalledTimes(3)

        // e.g. the dApp creates a provider again for the same session
        new DappAsyncProvider('http://example.com', sessionToken)
        expect(eventSourceCtor).toHaveBeenCalledTimes(4)

        emitSseEvent('txChanged', [{ id: 1 }])
        expect(txListener).toHaveBeenCalledWith({ id: 1 })
    })

    it('closes the old stream when the session token changes', () => {
        new DappAsyncProvider('http://example.com', sessionToken)
        const first = eventSourceInstance

        new DappAsyncProvider('http://example.com', `${sessionToken}-next`)

        expect(first.close).toHaveBeenCalledTimes(1)
        expect(eventSourceCtor).toHaveBeenCalledTimes(2)
    })

    it('processes an auth success event', async () => {
        const provider = new DappAsyncProvider(
            'http://example.com',
            sessionToken
        )

        const statusPayload = {
            session: {
                id: 'session-1',
            },
        }
        provider.request = vi.fn().mockResolvedValue(statusPayload)

        const statusListener = vi.fn()
        provider.on('statusChanged', statusListener)

        window.dispatchEvent(
            new MessageEvent('message', {
                data: {
                    type: WalletEvent.SPLICE_WALLET_IDP_AUTH_SUCCESS,
                    token: sessionToken,
                    sessionId: 'session-1',
                },
            })
        )

        await vi.waitFor(() => {
            expect(provider.request).toHaveBeenCalledWith({ method: 'status' })
            expect(statusListener).toHaveBeenCalledTimes(1)
            expect(statusListener).toHaveBeenCalledWith(statusPayload)
        })
    })
})
