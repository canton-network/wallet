// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type {
    DappNotificationEvent,
    NotificationSink,
    NotificationSubscriber,
} from '@canton-network/core-wallet-services'
import type express from 'express'
import type { Logger } from 'pino'

/** Sent right before the gateway ends the stream, so clients don't reconnect. */
export const SESSION_ENDED_EVENT = 'sessionEnded'

export interface SseOptions {
    /** How often a heartbeat comment is written to idle streams. */
    heartbeatMs?: number
    /** Max number of events kept per session for replay. */
    replayLimit?: number
    /**
     * How long events are kept for replay. Also how long a session keeps
     * buffering after its last stream disconnected.
     */
    replayWindowMs?: number
}

const DEFAULT_HEARTBEAT_MS = 15_000
const DEFAULT_REPLAY_LIMIT = 100
const DEFAULT_REPLAY_WINDOW_MS = 2 * 60_000

type Frame = { id: number; event: string; data: unknown; at: number }

function writeSSE(
    res: express.Response,
    event: string,
    data: unknown,
    id?: number
): void {
    if (res.writableEnded) return
    res.write(
        `${id === undefined ? '' : `id: ${id}\n`}event: ${event}\n` +
            `data: ${JSON.stringify(data)}\n\n`
    )
}

/**
 * Delivers the notifications of one session to its SSE streams.
 *
 * Wire format: one SSE `event` per notification, whose `data` is the JSON
 * encoded array of the arguments the event was emitted with, and whose `id`
 * grows by one per session. Recent events are kept in memory so a client that
 * reconnects with its last id gets what it missed. Idle streams get a comment
 * line every `heartbeatMs` so proxies don't time them out.
 */
export class SseNotificationSink implements NotificationSink {
    private readonly clients = new Set<express.Response>()
    private readonly frames: Frame[] = []
    private nextId = 1
    private heartbeat: ReturnType<typeof setInterval> | undefined
    private readonly heartbeatMs: number
    private readonly replayLimit: number
    readonly replayWindowMs: number

    constructor(
        private readonly logger: Logger,
        private readonly subscriber: NotificationSubscriber,
        options: SseOptions = {},
        private readonly onClose: () => void = () => {}
    ) {
        this.heartbeatMs = options.heartbeatMs ?? DEFAULT_HEARTBEAT_MS
        this.replayLimit = options.replayLimit ?? DEFAULT_REPLAY_LIMIT
        this.replayWindowMs = options.replayWindowMs ?? DEFAULT_REPLAY_WINDOW_MS
    }

    get hasClients(): boolean {
        return this.clients.size > 0
    }

    /**
     * Start streaming to `res`. With a `lastEventId` the buffered events after
     * it are written first. An id we don't know (or that is older than the
     * buffer) just starts the stream live.
     */
    attach(res: express.Response, lastEventId?: string): void {
        for (const frame of this.missedSince(lastEventId)) {
            writeSSE(res, frame.event, frame.data, frame.id)
        }
        this.clients.add(res)

        if (!this.heartbeat) {
            this.heartbeat = setInterval(() => {
                for (const client of this.clients) {
                    if (!client.writableEnded) client.write(': ping\n\n')
                }
            }, this.heartbeatMs)
            this.heartbeat.unref?.()
        }
    }

    detach(res: express.Response): void {
        this.clients.delete(res)
        if (!this.hasClients) this.stopHeartbeat()
    }

    send(event: DappNotificationEvent, args: unknown[]): void {
        this.logger.debug(
            { sessionId: this.subscriber.sessionId, event },
            `Emitting ${event} event via SSE`
        )
        const frame = { id: this.nextId++, event, data: args, at: Date.now() }
        this.frames.push(frame)
        this.prune(frame.at)

        for (const client of this.clients) {
            writeSSE(client, frame.event, frame.data, frame.id)
        }
    }

    close(): void {
        this.logger.info(
            { userId: this.subscriber.userId },
            'Session terminated by server. Forcing SSE teardown.'
        )
        for (const client of this.clients) {
            writeSSE(client, SESSION_ENDED_EVENT, [])
            client.end()
        }
        this.clients.clear()
        this.frames.length = 0
        this.stopHeartbeat()
        this.onClose()
    }

    private missedSince(lastEventId: string | undefined): Frame[] {
        if (!lastEventId || !/^\d+$/.test(lastEventId)) return []
        const last = Number(lastEventId)
        // ids we never handed out, e.g. from before a gateway restart
        if (last >= this.nextId) return []

        this.prune(Date.now())
        const oldest = this.frames[0]?.id ?? this.nextId
        if (last < oldest - 1) {
            this.logger.debug(
                { sessionId: this.subscriber.sessionId, lastEventId },
                'SSE last event id is older than the replay buffer, resuming live'
            )
            return []
        }
        return this.frames.filter((frame) => frame.id > last)
    }

    private prune(now: number): void {
        while (
            this.frames.length > this.replayLimit ||
            (this.frames[0] && now - this.frames[0].at > this.replayWindowMs)
        ) {
            this.frames.shift()
        }
    }

    private stopHeartbeat(): void {
        clearInterval(this.heartbeat)
        this.heartbeat = undefined
    }
}
