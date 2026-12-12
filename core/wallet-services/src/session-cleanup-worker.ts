// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { Store } from '@canton-network/core-wallet-store'
import { getLogger } from '@logtape/logtape'

const logger = getLogger(['core', 'wallet-services', 'session-cleanup-worker'])

/** Configuration for {@link SessionCleanupWorker}. */
export interface SessionCleanupWorkerOptions {
    /** How often to clean up, in ms. */
    intervalMs: number
    /**
     * How long a tokenless self-issued login session may stay unfinished,
     * in ms, before it is removed.
     */
    partialSessionMaxAgeMs: number
    /** Unscoped store, used to remove sessions across all users. */
    store: Pick<Store, 'removeExpiredSessions'>
    /** Current time. Defaults to the system clock. */
    now?: () => Date
}

/**
 * Background job that removes sessions nobody can use anymore: sessions whose
 * access token has expired, and self-issued login sessions that never got a
 * token within {@link SessionCleanupWorkerOptions.partialSessionMaxAgeMs}.
 *
 * Several gateways sharing one database can run it at the same time, since a
 * cleanup only deletes rows. Ticks are serialized: a tick started while
 * another is running does nothing.
 */
export class SessionCleanupWorker {
    private timer: ReturnType<typeof setInterval> | undefined
    private running = false

    constructor(private readonly options: SessionCleanupWorkerOptions) {}

    /** Starts the interval timer. Does nothing if already started. */
    start(): void {
        if (this.timer) {
            return
        }
        this.timer = setInterval(() => {
            void this.tick()
        }, this.options.intervalMs)
        logger.info('Session cleanup worker started', {
            intervalMs: this.options.intervalMs,
            partialSessionMaxAgeMs: this.options.partialSessionMaxAgeMs,
        })
    }

    /** Clears the interval timer. */
    stop(): void {
        if (this.timer) {
            clearInterval(this.timer)
            this.timer = undefined
        }
    }

    /** Runs one cleanup. */
    async tick(): Promise<void> {
        if (this.running) {
            return
        }
        this.running = true
        try {
            const now = this.options.now?.() ?? new Date()
            const partialCreatedBefore = new Date(
                now.getTime() - this.options.partialSessionMaxAgeMs
            )
            const removed = await this.options.store.removeExpiredSessions(
                now,
                partialCreatedBefore
            )
            if (removed > 0) {
                logger.info('Removed expired sessions', { removed })
            } else {
                logger.debug('No expired sessions to remove')
            }
        } catch (err) {
            logger.error('Session cleanup failed', { err })
        } finally {
            this.running = false
        }
    }
}
