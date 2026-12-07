// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { Store } from '@canton-network/core-wallet-store'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { initializeLogRecorder } from './__tests__/test-utils.ts'
import { SessionCleanupWorker } from './session-cleanup-worker.ts'

const recorder = await initializeLogRecorder()

const NOW = new Date('2026-12-07T12:00:00.000Z')
const HOUR = 60 * 60 * 1000

function createDeferred<T>() {
    let resolve!: (value: T) => void
    const promise = new Promise<T>((res) => {
        resolve = res
    })
    return { promise, resolve }
}

function createWorker(
    removeExpiredSessions = vi
        .fn<Store['removeExpiredSessions']>()
        .mockResolvedValue(0)
) {
    const store = { removeExpiredSessions }
    const worker = new SessionCleanupWorker({
        intervalMs: 1000,
        partialSessionMaxAgeMs: 24 * HOUR,
        store,
        now: () => NOW,
    })
    return { worker, store }
}

describe('SessionCleanupWorker', () => {
    beforeEach(() => {
        recorder.clear()
    })

    afterEach(() => {
        vi.useRealTimers()
    })

    it('removes expired sessions and partial sessions older than the max age', async () => {
        const { worker, store } = createWorker()

        await worker.tick()

        expect(store.removeExpiredSessions).toHaveBeenCalledExactlyOnceWith(
            NOW,
            new Date('2026-12-06T12:00:00.000Z')
        )
    })

    it('logs how many sessions were removed', async () => {
        const { worker } = createWorker(
            vi.fn<Store['removeExpiredSessions']>().mockResolvedValue(3)
        )

        await worker.tick()

        recorder.assertLogged({
            level: 'info',
            message: 'Removed expired sessions',
            properties: { removed: 3 },
        })
    })

    it('only logs at debug level when nothing was removed', async () => {
        const { worker } = createWorker()

        await worker.tick()

        expect(recorder.filter({ level: 'info' })).toHaveLength(0)
        recorder.assertLogged({
            level: 'debug',
            message: 'No expired sessions to remove',
        })
    })

    it('uses the system clock when no clock is given', async () => {
        vi.useFakeTimers({ now: NOW })
        const removeExpiredSessions = vi
            .fn<Store['removeExpiredSessions']>()
            .mockResolvedValue(0)
        const worker = new SessionCleanupWorker({
            intervalMs: 1000,
            partialSessionMaxAgeMs: HOUR,
            store: { removeExpiredSessions },
        })

        await worker.tick()

        expect(removeExpiredSessions).toHaveBeenCalledExactlyOnceWith(
            NOW,
            new Date('2026-12-07T11:00:00.000Z')
        )
    })

    it('logs a failed cleanup and runs again on the next tick', async () => {
        const error = new Error('db down')
        const removeExpiredSessions = vi
            .fn<Store['removeExpiredSessions']>()
            .mockRejectedValueOnce(error)
            .mockResolvedValueOnce(1)
        const { worker } = createWorker(removeExpiredSessions)

        await expect(worker.tick()).resolves.toBeUndefined()

        recorder.assertLogged({
            level: 'error',
            message: 'Session cleanup failed',
            properties: { err: error },
        })

        await worker.tick()

        expect(removeExpiredSessions).toHaveBeenCalledTimes(2)
        recorder.assertLogged({
            level: 'info',
            message: 'Removed expired sessions',
            properties: { removed: 1 },
        })
    })

    it('ignores a tick started while another tick is in flight', async () => {
        const deferred = createDeferred<number>()
        const removeExpiredSessions = vi
            .fn<Store['removeExpiredSessions']>()
            .mockReturnValue(deferred.promise)
        const { worker } = createWorker(removeExpiredSessions)

        const first = worker.tick()
        await worker.tick()

        expect(removeExpiredSessions).toHaveBeenCalledOnce()

        deferred.resolve(0)
        await first
        await worker.tick()

        expect(removeExpiredSessions).toHaveBeenCalledTimes(2)
    })

    it('starts a single timer when start() is called twice and stop() clears it', async () => {
        vi.useFakeTimers()
        const { worker, store } = createWorker()

        worker.start()
        worker.start()

        expect(
            recorder.filter({ message: 'Session cleanup worker started' })
        ).toHaveLength(1)

        await vi.advanceTimersByTimeAsync(1000)
        expect(store.removeExpiredSessions).toHaveBeenCalledOnce()

        worker.stop()

        await vi.advanceTimersByTimeAsync(5000)
        expect(store.removeExpiredSessions).toHaveBeenCalledOnce()
    })
})
