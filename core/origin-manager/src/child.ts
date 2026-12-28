// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { WalletEvent } from '@canton-network/core-types'

import type { OriginManagerConstructor } from './common.ts'
import { OriginManager } from './manager.ts'

export class ChildWindowOriginManager extends OriginManager {
    protected readonly messageToReceive =
        WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN

    private readonly parentWindow: Window | null
    private readonly originPolicy: ((origin: string) => boolean) | undefined
    private readonly pendingMessages: unknown[] = []
    private pendingMessageTimeout: ReturnType<typeof setTimeout> | undefined

    constructor(
        childOptions?: OriginManagerConstructor & {
            /**
             * The window allowed to complete the handshake, and the one
             * messages are sent to. Defaults to `window.opener`; `null` means
             * there is no parent, so nothing is listened for or sent.
             */
            parentWindow?: Window | null
            /**
             * Decides which parent origins may complete the handshake, e.g.
             * `(origin) => allowlist.includes(origin)`. Without it, any page
             * that opens this window can complete the handshake and receive
             * the messages it sends, queued ones included.
             */
            isOriginAllowed?: (origin: string) => boolean
        }
    ) {
        super(childOptions)
        this.originPolicy = childOptions?.isOriginAllowed
        this.parentWindow =
            childOptions?.parentWindow === undefined
                ? (window.opener ?? null)
                : childOptions.parentWindow
        if (!this.parentWindow) {
            this._logger.info(
                'No parent window, so no handshake can complete; not listening for one.'
            )
            this.removeListener()
        }
    }

    /**
     * Only the parent window may complete the handshake: another window with
     * a reference to this one could otherwise claim to be the parent, get its
     * origin trusted and consume the one-shot listener. With no parent, no
     * sender is trusted (a sourceless event must not match a `null` parent).
     * The parent's origin must also pass the `isOriginAllowed` option.
     */
    protected override isTrustedSender(event: MessageEvent): boolean {
        return (
            this.parentWindow !== null &&
            event.source === this.parentWindow &&
            this.isOriginAllowed(event.origin)
        )
    }

    private isOriginAllowed(origin: string): boolean {
        return this.originPolicy?.(origin) ?? true
    }

    /**
     * Acknowledges the handshake before delivering any queued messages.
     */
    protected readonly classHandshakeCallback = (event: MessageEvent) => {
        // isTrustedSender only lets the parent window's handshake through.
        if (!this.parentWindow) return
        this.handshake({
            window: this.parentWindow,
            origin: event.origin,
        })
        const messages = this.pendingMessages.splice(0)
        this.removeListener()
        messages.forEach((message) => this.postMessage(message, event.origin))
    }

    /**
     * Unregisters the handshake message listener and discards queued
     * messages along with their timeout.
     */
    override removeListener() {
        super.removeListener()
        this.pendingMessages.length = 0
        if (this.pendingMessageTimeout !== undefined) {
            clearTimeout(this.pendingMessageTimeout)
            this.pendingMessageTimeout = undefined
        }
    }

    /**
     * Sends to the parent window. With no origin and none trusted yet, the
     * message is cloned and queued until the handshake, then sent in order;
     * the queue is discarded `handshakeTimeoutMs` after its first message if
     * no handshake completes. With no origin otherwise, sends to every trusted
     * origin. With an origin, sends only if it is trusted. Without a parent
     * window, nothing is sent.
     */
    public readonly postMessage = (
        message: unknown,
        origin?: Window['origin']
    ) => {
        if (!this.parentWindow) {
            this._logger.warn(
                "Can't send a message since no window was specified.",
                {
                    parentWindow: this.parentWindow,
                    origin,
                }
            )
            return
        }
        if (!origin && this.trustedOrigins.size === 0) {
            this.pendingMessages.push(structuredClone(message))
            if (this.pendingMessageTimeout === undefined) {
                this.pendingMessageTimeout = setTimeout(() => {
                    this.pendingMessages.length = 0
                    this.pendingMessageTimeout = undefined
                    this._logger.warn(
                        'Timed out waiting for the parent handshake; discarding queued messages.'
                    )
                }, this.handshakeTimeoutMs)
            }
            return
        }
        this.postMessageFactory({
            window: this.parentWindow,
            ...(origin ? { origin } : {}),
        })(message)
    }
}
