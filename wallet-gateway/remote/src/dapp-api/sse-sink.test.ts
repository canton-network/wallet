// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type express from 'express'
import { pino } from 'pino'
import { sink } from 'pino-test'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { type SseOptions, SseNotificationSink } from './sse-sink.ts'

function fakeResponse() {
    const res = {
        writableEnded: false,
        write: vi.fn(),
        end: vi.fn(() => {
            res.writableEnded = true
        }),
        text: () => res.write.mock.calls.map(([chunk]) => chunk).join(''),
    }
    return res
}

const subscriber = { sessionId: 'session-1', userId: 'user-1' }

function newSink(options?: SseOptions, onClose?: () => void) {
    return new SseNotificationSink(pino(sink()), subscriber, options, onClose)
}

function attach(
    sseSink: SseNotificationSink,
    lastEventId?: string
): ReturnType<typeof fakeResponse> {
    const res = fakeResponse()
    sseSink.attach(res as unknown as express.Response, lastEventId)
    return res
}

describe('SseNotificationSink', () => {
    afterEach(() => {
        vi.useRealTimers()
    })

    it('writes each event as an SSE frame with an id and the JSON encoded args', () => {
        const sseSink = newSink()
        const res = attach(sseSink)

        sseSink.send('txChanged', [{ status: 'pending', commandId: 'c1' }])
        sseSink.send('accountsChanged', [[]])

        expect(res.text()).toBe(
            'id: 1\nevent: txChanged\n' +
                'data: [{"status":"pending","commandId":"c1"}]\n\n' +
                'id: 2\nevent: accountsChanged\ndata: [[]]\n\n'
        )
        expect(res.end).not.toHaveBeenCalled()
    })

    it('sends a terminal event and ends the streams on close', () => {
        const onClose = vi.fn()
        const sseSink = newSink({}, onClose)
        const res = attach(sseSink)

        sseSink.close()

        expect(res.text()).toBe('event: sessionEnded\ndata: []\n\n')
        expect(res.end).toHaveBeenCalledTimes(1)
        expect(onClose).toHaveBeenCalledTimes(1)
        expect(sseSink.hasClients).toBe(false)
    })

    it('replays the events after the last event id', () => {
        const sseSink = newSink()
        sseSink.send('txChanged', [{ n: 1 }])
        sseSink.send('txChanged', [{ n: 2 }])
        sseSink.send('txChanged', [{ n: 3 }])

        const res = attach(sseSink, '1')

        expect(res.text()).toBe(
            'id: 2\nevent: txChanged\ndata: [{"n":2}]\n\n' +
                'id: 3\nevent: txChanged\ndata: [{"n":3}]\n\n'
        )
    })

    it('starts live when the last event id is up to date, unknown or invalid', () => {
        const sseSink = newSink()
        sseSink.send('txChanged', [{ n: 1 }])

        for (const lastEventId of ['1', '42', 'abc', '']) {
            expect(attach(sseSink, lastEventId).write).not.toHaveBeenCalled()
        }
    })

    it('starts live when the last event id fell out of the buffer', () => {
        const sseSink = newSink({ replayLimit: 2 })
        for (let n = 1; n <= 4; n++) sseSink.send('txChanged', [{ n }])

        // id 1 is gone, so we can't tell what the client missed
        expect(attach(sseSink, '1').write).not.toHaveBeenCalled()
        expect(attach(sseSink, '2').text()).toBe(
            'id: 3\nevent: txChanged\ndata: [{"n":3}]\n\n' +
                'id: 4\nevent: txChanged\ndata: [{"n":4}]\n\n'
        )
    })

    it('drops events older than the replay window', () => {
        vi.useFakeTimers()
        const sseSink = newSink({ replayWindowMs: 1_000 })
        sseSink.send('txChanged', [{ n: 1 }])
        sseSink.send('txChanged', [{ n: 2 }])

        vi.advanceTimersByTime(1_001)

        expect(attach(sseSink, '1').write).not.toHaveBeenCalled()
    })

    it('writes heartbeat comments while a stream is attached', () => {
        vi.useFakeTimers()
        const sseSink = newSink({ heartbeatMs: 100 })
        const res = attach(sseSink)

        vi.advanceTimersByTime(250)
        expect(res.text()).toBe(': ping\n\n: ping\n\n')

        sseSink.detach(res as unknown as express.Response)
        vi.advanceTimersByTime(1_000)
        expect(res.write).toHaveBeenCalledTimes(2)
    })

    it('keeps only the newest events and keeps counting ids', () => {
        const sseSink = newSink({ replayLimit: 3 })
        for (let n = 1; n <= 10; n++) sseSink.send('txChanged', [{ n }])

        expect(attach(sseSink, '7').text()).toBe(
            'id: 8\nevent: txChanged\ndata: [{"n":8}]\n\n' +
                'id: 9\nevent: txChanged\ndata: [{"n":9}]\n\n' +
                'id: 10\nevent: txChanged\ndata: [{"n":10}]\n\n'
        )
        expect(attach(sseSink, '6').write).not.toHaveBeenCalled()
    })

    it('stops the heartbeat when the session ends', () => {
        vi.useFakeTimers()
        const sseSink = newSink({ heartbeatMs: 100 })
        const res = attach(sseSink)

        sseSink.close()
        vi.advanceTimersByTime(1_000)

        expect(res.text()).toBe('event: sessionEnded\ndata: []\n\n')
    })

    it('does not write to a stream that already ended', () => {
        vi.useFakeTimers()
        const sseSink = newSink({ heartbeatMs: 100 })
        const res = attach(sseSink)
        res.writableEnded = true

        sseSink.send('txChanged', [{}])
        vi.advanceTimersByTime(250)

        expect(res.write).not.toHaveBeenCalled()
    })
})
