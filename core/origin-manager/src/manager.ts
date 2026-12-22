// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { SpliceMessageHandshake, WalletEvent } from '@canton-network/core-types'
import { z } from 'zod'

import type { OriginManagerConstructor } from './common.ts'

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
        options?.trustedOrigins?.forEach((origin) =>
            this.trustedOrigins.add(origin)
        )
        this._logger = options?.logger ?? console
        this.addListener()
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
     * Registers the handshake message listener.
     */
    public addListener() {
        window.addEventListener('message', this.listener)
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
                    establishedWindow.postMessage(message, origin)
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

            establishedWindow.postMessage(message, options.origin)
            return true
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
        const storageValue = sessionStorage.getItem(this.sessionStorageKey)
        if (!storageValue) {
            this._logger.info(
                'Skipping loading origins from session storage as no entries were found.'
            )
            return
        }
        const persistedOrigins = z
            .array(z.url())
            .safeParse(JSON.parse(storageValue))

        if (persistedOrigins.success)
            persistedOrigins.data.forEach((origin) =>
                this.trustedOrigins.add(origin)
            )
    }

    /**
     * Users Session Storage to save current state of origin set.
     */
    private saveOrigins() {
        const storageValue = [...this.trustedOrigins.values()]
        sessionStorage.setItem(
            this.sessionStorageKey,
            JSON.stringify(storageValue)
        )
    }
}
