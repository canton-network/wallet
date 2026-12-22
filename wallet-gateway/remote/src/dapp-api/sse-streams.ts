// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    type INotificationService,
    type NotificationSubscriber,
    subscribeNotifications,
} from '@canton-network/core-wallet-services'
import type express from 'express'
import type { Logger } from 'pino'

import { SseNotificationSink, type SseOptions } from './sse-sink.ts'

type SessionStream = {
    sink: SseNotificationSink
    unsubscribe: () => void
    expiry: ReturnType<typeof setTimeout> | undefined
}

/**
 * Keeps one notification subscription per session for its SSE streams. When
 * the last stream of a session disconnects, the subscription stays around for
 * the replay window, so a client that reconnects gets the events it missed.
 *
 * Replay is in memory, so it only works when the client reconnects to the
 * same gateway instance.
 */
export class SseStreams {
    private readonly sessions = new Map<string, SessionStream>()

    constructor(
        private readonly notificationService: INotificationService,
        private readonly logger: Logger,
        private readonly options: SseOptions = {}
    ) {}

    /** @returns a function that detaches `res` again; call it on disconnect. */
    attach(
        subscriber: NotificationSubscriber,
        res: express.Response,
        lastEventId?: string
    ): () => void {
        const stream = this.streamFor(subscriber)
        clearTimeout(stream.expiry)
        stream.expiry = undefined
        stream.sink.attach(res, lastEventId)

        let attached = true
        return () => {
            if (!attached) return
            attached = false
            stream.sink.detach(res)
            if (stream.sink.hasClients || !this.isCurrent(subscriber, stream))
                return

            stream.expiry = setTimeout(
                () => this.drop(subscriber.sessionId, stream),
                stream.sink.replayWindowMs
            )
            stream.expiry.unref?.()
        }
    }

    private streamFor(subscriber: NotificationSubscriber): SessionStream {
        const existing = this.sessions.get(subscriber.sessionId)
        if (existing) return existing

        const stream: SessionStream = {
            sink: new SseNotificationSink(
                this.logger,
                subscriber,
                this.options,
                () => {
                    clearTimeout(stream.expiry)
                    this.sessions.delete(subscriber.sessionId)
                }
            ),
            unsubscribe: () => {},
            expiry: undefined,
        }
        stream.unsubscribe = subscribeNotifications(
            this.notificationService,
            subscriber,
            stream.sink
        )
        this.sessions.set(subscriber.sessionId, stream)
        return stream
    }

    private isCurrent(
        subscriber: NotificationSubscriber,
        stream: SessionStream
    ): boolean {
        return this.sessions.get(subscriber.sessionId) === stream
    }

    private drop(sessionId: string, stream: SessionStream): void {
        if (this.sessions.get(sessionId) !== stream || stream.sink.hasClients)
            return
        stream.unsubscribe()
        this.sessions.delete(sessionId)
    }
}
