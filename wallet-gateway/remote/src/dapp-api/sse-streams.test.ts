// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { NotificationService } from '@canton-network/core-wallet-services'
import type express from 'express'
import { pino } from 'pino'
import { sink } from 'pino-test'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { SseStreams } from './sse-streams.ts'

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

function setup() {
    const service = new NotificationService()
    const streams = new SseStreams(service, pino(sink()), {
        replayWindowMs: 1_000,
    })
    const attach = (lastEventId?: string) => {
        const res = fakeResponse()
        const detach = streams.attach(
            subscriber,
            res as unknown as express.Response,
            lastEventId
        )
        return { res, detach }
    }
    return { service, attach }
}

describe('SseStreams', () => {
    afterEach(() => {
        vi.useRealTimers()
    })

    it('replays what a client missed while it was disconnected', () => {
        const { service, attach } = setup()
        const notifier = service.getNotifier('session-1')

        const first = attach()
        notifier.emit('txChanged', { n: 1 })
        first.detach()

        notifier.emit('txChanged', { n: 2 })
        service.getNotifier('user-1').emit('accountsChanged', [])

        const second = attach('1')
        expect(second.res.text()).toBe(
            'id: 2\nevent: txChanged\ndata: [{"n":2}]\n\n' +
                'id: 3\nevent: accountsChanged\ndata: [[]]\n\n'
        )
    })

    it('unsubscribes once nobody reconnected within the replay window', () => {
        vi.useFakeTimers()
        const { service, attach } = setup()
        const notifier = service.getNotifier('session-1')

        attach().detach()
        expect(notifier.emit('txChanged', {})).toBe(true)

        vi.advanceTimersByTime(1_000)
        expect(notifier.emit('txChanged', {})).toBe(false)

        // a later stream starts a fresh subscription
        attach()
        expect(notifier.emit('txChanged', {})).toBe(true)
    })

    it('keeps the subscription while another stream is attached', () => {
        vi.useFakeTimers()
        const { service, attach } = setup()
        const notifier = service.getNotifier('session-1')

        const first = attach()
        const second = attach()
        first.detach()
        vi.advanceTimersByTime(5_000)

        notifier.emit('txChanged', { n: 1 })
        expect(second.res.text()).toBe(
            'id: 1\nevent: txChanged\ndata: [{"n":1}]\n\n'
        )
    })

    it('ends every stream and stops buffering on logout', () => {
        const { service, attach } = setup()
        const notifier = service.getNotifier('session-1')

        const { res, detach } = attach()
        notifier.emit('logout')
        detach()

        expect(res.text()).toBe('event: sessionEnded\ndata: []\n\n')
        expect(res.end).toHaveBeenCalledTimes(1)
        expect(notifier.emit('txChanged', {})).toBe(false)
    })

    it('starts live once the replay window is over', () => {
        vi.useFakeTimers()
        const { service, attach } = setup()
        const notifier = service.getNotifier('session-1')

        const first = attach()
        notifier.emit('txChanged', { n: 1 })
        notifier.emit('txChanged', { n: 2 })
        first.detach()
        vi.advanceTimersByTime(1_000)

        // missed while nobody was subscribed
        notifier.emit('txChanged', { n: 3 })

        const second = attach('2')
        notifier.emit('txChanged', { n: 4 })
        expect(second.res.text()).toBe(
            'id: 1\nevent: txChanged\ndata: [{"n":4}]\n\n'
        )
    })
})
