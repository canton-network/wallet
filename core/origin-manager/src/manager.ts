// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { SpliceMessageHandshake, WalletEvent } from '@canton-network/core-types'
import { z } from 'zod'

import { OPAQUE_ORIGIN, type OriginManagerConstructor } from './common.ts'

export abstract class OriginManager {
    protected trustedOrigins: Set<Location['origin']> = new Set()
    protected abstract readonly messageToReceive: WalletEvent
    protected abstract readonly classHandshakeCallback: (
        event: MessageEvent
    ) => void
    protected readonly _logger: Console

    /**
     * IMPORTANT: each child constructor must call `this.loadOrigins()` AFTER calling `super()`.
     */
    constructor(private options?: OriginManagerConstructor) {
        ;[...new Set(options?.trustedOrigins)].map((origin) => {
            this.trustedOrigins.add(origin)
        })
        this._logger = options?.logger ?? console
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
     * messages only from its parent window. The parent accepts ACKs only from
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
                    'Ignoring a handshake sent by an untrusted window.',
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
        this.saveOrigins()
        this.classHandshakeCallback(event)
        this.options?.userHandshakeCallback?.(event)
    })

    /**
     * Sends a handshake message to the target window and origin.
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
     * Returns true when the origin has completed handshake validation.
     */
    public assert(origin: Location['origin']) {
        return this.trustedOrigins.has(origin)
    }

    /**
     * Unregisters the handshake message listener.
     */
    public removeListener() {
        window.removeEventListener('message', this.listener)
    }

    /**
     * Posts a message only when the target origin is trusted. Sends message to all trusted origins if not specified.
     * @returns Boolean which indicates if message was sent or not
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
                    "Can't send the message as the origin is not trusted.",
                    {
                        message,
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
            "Can't send the message as opaque origins are not supported.",
            { message, origin }
        )
        return false
    }

    /**
     * Sends an arbitrary message to a previously trusted origin.
     */
    public abstract postMessage: (
        message: unknown,
        origin?: Location['origin']
    ) => void

    private get sessionStorageKey() {
        return this.messageToReceive
    }

    /**
     * Uses Session Storage to get previously saved origins. Relies on `this.messageToReceive` to work properly, hence it must be called after invoking child `super` call. Does nothing if the value can't be found or properly parsed.
     */
    protected loadOrigins() {
        let storedValue: unknown
        try {
            const storageValue = sessionStorage.getItem(this.sessionStorageKey)
            if (!storageValue) {
                this._logger.info(
                    'Skipping loading origins from session storage as no entries were found.'
                )
                return
            }
            storedValue = JSON.parse(storageValue)
        } catch {
            // Storage may be blocked (sandboxed pages) or hold a malformed value
            // written by the page itself; either way, start without saved origins.
            this._logger.warn(
                'Skipping loading origins as session storage is unavailable or malformed.'
            )
            return
        }
        const persistedOrigins = z.array(z.url()).safeParse(storedValue)

        if (persistedOrigins.success)
            persistedOrigins.data.forEach((origin) =>
                this.trustedOrigins.add(origin)
            )
    }

    /**
     * Users Session Storage to save current state of origin set. Saving only
     * spares a new handshake after a reload, so a failure is not fatal.
     */
    private saveOrigins() {
        const storageValue = [...this.trustedOrigins.values()]
        try {
            sessionStorage.setItem(
                this.sessionStorageKey,
                JSON.stringify(storageValue)
            )
        } catch {
            this._logger.warn(
                'Could not save origins as session storage is unavailable.'
            )
        }
    }
}
