// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { WalletEvent } from '@canton-network/core-types'

import { OPAQUE_ORIGIN, type OriginManagerConstructor } from './common.ts'
import { OriginManager } from './manager.ts'

export class ParentWindowOriginManager extends OriginManager {
    protected readonly messageToReceive =
        WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN_ACK

    private readonly childWindow: Window | undefined

    /**
     * Per origin this window polls for an ACK: the handshake interval, its
     * timeout and the messages queued for that origin.
     */
    private readonly pollingMap = new Map<
        Location['origin'],
        {
            timeout: ReturnType<typeof setTimeout>
            interval: ReturnType<typeof setInterval>
            messages: unknown[]
        }
    >()

    constructor(
        parentOptions?: OriginManagerConstructor & {
            /**
             * The window handshakes and messages are posted to, e.g. a popup
             * this window opened, and the only one whose ACKs are accepted.
             * Defaults to this window, for a child sharing it, such as a
             * content script; the sender's window is then not checked.
             */
            childWindow?: Window
        }
    ) {
        super(parentOptions)
        this.childWindow = parentOptions?.childWindow
    }

    /**
     * Only an origin this window is polling may ACK the handshake. Repeated
     * ACKs from an origin that is already trusted are let through too. With
     * the `childWindow` option, the ACK must also come from that window.
     */
    protected isTrustedSender(event: MessageEvent): boolean {
        if (this.childWindow && event.source !== this.childWindow) return false
        return (
            this.pollingMap.has(event.origin) ||
            this.trustedOrigins.has(event.origin)
        )
    }

    /**
     * Stops polling the origin once it ACKs and sends it the queued messages
     * in order. The origin is already trusted at this point.
     */
    protected readonly classHandshakeCallback = (event: MessageEvent) => {
        const messages = this.pollingMap.get(event.origin)?.messages ?? []
        this.stopPolling(event.origin)
        messages.forEach((message) => this.postMessage(message, event.origin))
    }

    /**
     * Stops polling the origin, if it is polled, and forgets its queued
     * messages. Unless the origin is trusted, a late ACK is then ignored.
     */
    private stopPolling(origin: Location['origin']) {
        const polling = this.pollingMap.get(origin)
        if (!polling) return
        clearInterval(polling.interval)
        clearTimeout(polling.timeout)
        this.pollingMap.delete(origin)
    }

    /**
     * Posts a message to the child window (this window unless the
     * `childWindow` option is set), addressed to a trusted origin, or to
     * every trusted origin when none is given (skipped with a warning when
     * none is trusted). For an origin not trusted yet, starts polling it for a
     * handshake and queues the message; further messages to it while it is
     * polled join the queue. Queued messages are cloned, and sent in order once
     * the origin ACKs. If it doesn't ACK within `handshakeTimeoutMs`, the
     * queue is discarded and a late ACK is ignored. Opaque origins (`'null'`)
     * are refused.
     */
    public readonly postMessage = (
        message: unknown,
        origin?: Location['origin']
    ) => {
        // origin is given and trusted or we're looping over all trusted origins
        const isOriginTrusted = origin && this.assert(origin)
        const isNoOriginGivenAndAnyOriginsTrusted =
            !origin && this.trustedOrigins.size
        if (isOriginTrusted || isNoOriginGivenAndAnyOriginsTrusted) {
            if (isNoOriginGivenAndAnyOriginsTrusted) {
                this._logger.info(
                    'No origin given, sending to all trusted origins'
                )
            }
            this.postMessageFactory({
                origin: origin ?? '',
                window: this.childWindow ?? window,
            })(message)
            return
        }
        if (origin === OPAQUE_ORIGIN) {
            // A handshake can't name an opaque origin, so it can only be
            // trusted up front, through the `trustedOrigins` option.
            this._logger.warn(
                "Can't send the message as an opaque origin can't complete a handshake."
            )
            return
        }
        if (!origin) {
            this._logger.warn(
                'No origin given and no origin trusted to post the message, skipping...'
            )
            return
        }

        // Queued messages are snapshots, sent in order once the origin ACKs.
        const polling = this.pollingMap.get(origin)
        if (polling) {
            polling.messages.push(structuredClone(message))
            return
        }
        // Cloned before the timers start, as cloning throws on e.g. functions.
        this.startPolling(origin, [structuredClone(message)])
    }

    /**
     * Starts the handshake with an origin without sending it a message, for a
     * child that only needs to learn this window's origin. Does nothing if the
     * origin is already trusted or polled. Opaque origins (`'null'`) are
     * refused.
     */
    public connect(origin: Location['origin']) {
        if (origin === OPAQUE_ORIGIN) {
            this._logger.warn(
                "Can't connect as an opaque origin can't complete a handshake."
            )
            return
        }
        if (!origin || this.assert(origin) || this.pollingMap.has(origin)) {
            return
        }
        this.startPolling(origin, [])
    }

    /**
     * Every 500 ms, posts a handshake to the child window, addressed to the
     * child origin, until that origin ACKs or `handshakeTimeoutMs` passes.
     */
    private startPolling(origin: Location['origin'], messages: unknown[]) {
        const interval = setInterval(() => {
            this.handshake({
                window: this.childWindow ?? window,
                origin,
            })
        }, 500)
        const timeout = setTimeout(() => {
            this.stopPolling(origin)
            this._logger.warn('Polling {origin} timed out!', { origin })
        }, this.handshakeTimeoutMs)
        this.pollingMap.set(origin, {
            interval,
            timeout,
            messages,
        })
    }

    /**
     * Unregisters the handshake message listener and stops every poll:
     * queued messages are discarded and late ACKs are ignored.
     */
    override removeListener() {
        super.removeListener()
        this.pollingMap.forEach((_, origin) => this.stopPolling(origin))
    }
}
