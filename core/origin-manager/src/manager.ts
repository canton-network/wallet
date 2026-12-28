// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { SpliceMessageHandshake, WalletEvent } from '@canton-network/core-types'
import { getLogger, type Logger } from '@logtape/logtape'

import {
    DEFAULT_HANDSHAKE_TIMEOUT_MS,
    OPAQUE_ORIGIN,
    type OriginManagerConstructor,
} from './common.ts'

export abstract class OriginManager {
    protected trustedOrigins: Set<Location['origin']> = new Set()
    protected abstract readonly messageToReceive: WalletEvent
    protected abstract readonly classHandshakeCallback: (
        event: MessageEvent
    ) => void
    protected readonly _logger: Logger
    protected readonly handshakeTimeoutMs: number

    /**
     * Trusted origins are kept in memory only, so a reload needs a new handshake.
     */
    constructor(private options?: OriginManagerConstructor) {
        ;[...new Set(options?.trustedOrigins)].filter(Boolean).map((origin) => {
            this.trustedOrigins.add(origin)
        })
        this._logger = options?.logger ?? getLogger(['core', 'origin-manager'])
        this.handshakeTimeoutMs =
            options?.handshakeTimeoutMs ?? DEFAULT_HANDSHAKE_TIMEOUT_MS
        window.addEventListener('message', this.listener)
    }

    /**
     * Returns the complementary handshake message to send.
     */
    protected get messageToSend() {
        return this.messageToReceive ===
            WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN
            ? WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN_ACK
            : WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN
    }

    /**
     * Returns whether the sender may complete the handshake. The child accepts
     * messages only from its parent window, and only from origins its
     * `isOriginAllowed` option allows. The parent accepts ACKs only from
     * origins it expects to respond or already trusts.
     */
    protected abstract isTrustedSender(event: MessageEvent): boolean

    /**
     * Creates a listener function that validates incoming handshake messages before invoking the callback.
     */
    protected listenerFactory =
        (callback: (cbEvent: MessageEvent) => void) =>
        (event: MessageEvent) => {
            const parsedData = SpliceMessageHandshake.safeParse(event.data)
            if (
                !parsedData.success ||
                event.origin !== parsedData.data.origin ||
                parsedData.data.type !== this.messageToReceive
            )
                return
            if (!this.isTrustedSender(event)) {
                this._logger.warn(
                    'Ignoring a handshake sent by an untrusted window from {origin}.',
                    {
                        origin: event.origin,
                    }
                )
                return
            }
            callback(event)
        }

    /**
     * Validates and processes incoming handshake messages.
     */
    private listener = this.listenerFactory((event) => {
        this.trustedOrigins.add(event.origin)
        this.classHandshakeCallback(event)
        this.options?.userHandshakeCallback?.(event)
    })

    /**
     * Sends a handshake message to the target window (this window if none is
     * given), addressed to the given origin.
     */
    protected handshake(options: {
        window?: Window
        origin: Location['origin']
    }) {
        ;(options?.window ?? window).postMessage(
            {
                type: this.messageToSend,
                origin: window.location.origin,
            },
            options.origin
        )
    }

    /**
     * Returns true when the origin is trusted: it was passed in the
     * `trustedOrigins` option or has completed a handshake.
     */
    public assert(origin: Location['origin']) {
        return this.trustedOrigins.has(origin)
    }

    /**
     * Trusts an origin without a handshake, like the `trustedOrigins` option,
     * for origins only known after construction. Opaque origins and empty
     * strings are ignored.
     *
     * **WARNING: unsafe, use with caution.** This bypasses the handshake and
     * its sender checks: the origin passes `assert` and can receive messages,
     * including those sent to all trusted origins, for the manager's lifetime.
     * Only pass origins from a source you already trust, never ones taken from
     * a message event or other unverified input.
     */
    public trust(origin: Location['origin']) {
        if (!origin || origin === OPAQUE_ORIGIN) return
        this.trustedOrigins.add(origin)
    }

    /**
     * Unregisters the handshake message listener. Subclasses also discard
     * what is waiting on a handshake.
     */
    public removeListener() {
        window.removeEventListener('message', this.listener)
    }

    /**
     * Posts a message only when the target origin is trusted. Sends message to all trusted origins if not specified.
     * @returns Boolean which indicates if message was sent or not. When sending
     * to all trusted origins it is always true, even if none could be sent to.
     */
    protected postMessageFactory =
        (options?: Partial<{ origin: Location['origin']; window: Window }>) =>
        (message: unknown) => {
            const establishedWindow = options?.window ?? window
            if (!options?.origin) {
                this._logger.info('Sending message to all trusted origins')
                this.trustedOrigins.forEach((origin) => {
                    this.send(establishedWindow, message, origin)
                })
                return true
            }
            if (!this.assert(options.origin)) {
                this._logger.warn(
                    "Can't send the message as the origin {origin} is not trusted.",
                    {
                        origin: options.origin,
                    }
                )
                return false
            }

            return this.send(establishedWindow, message, options.origin)
        }

    /**
     * Posts to a trusted origin. Opaque origins (`'null'`: `file:` pages,
     * sandboxed frames) are not supported: `'null'` can't be named as a
     * `postMessage` target, so the message is dropped instead.
     * @returns Boolean which indicates if message was sent or not
     */
    private send(
        targetWindow: Window,
        message: unknown,
        origin: Location['origin']
    ) {
        if (origin !== OPAQUE_ORIGIN) {
            targetWindow.postMessage(message, origin)
            return true
        }
        this._logger.warn(
            "Can't send the message to {origin} as opaque origins are not supported.",
            { origin }
        )
        return false
    }

    /**
     * Sends an arbitrary message to a trusted origin, or to all trusted origins
     * when none is given. Each subclass decides what happens to a message sent
     * before a handshake completes.
     */
    public abstract postMessage: (
        message: unknown,
        origin?: Location['origin']
    ) => void
}
