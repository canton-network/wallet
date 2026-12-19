// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { SpliceMessageHandshake, WalletEvent } from '@canton-network/core-types'
import { z } from 'zod'

const HANDSHAKE_TIMEOUT_MS = 10_000

/** What `location.origin` reads on pages with an opaque origin. */
const OPAQUE_ORIGIN = 'null'

type OriginManagerConstructor = {
    readonly userHandshakeCallback?: (event: MessageEvent) => void
    /**
     * Origins trusted up front without a handshake, e.g. the page's own
     * origin when messaging the same window from a content script.
     */
    readonly trustedOrigins?: readonly Location['origin'][]
    readonly logger?: Console
}

abstract class OriginManager {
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
                    { origin: event.origin }
                )
                return
            }
            callback(event)
        }

    /**
     * Whether the window that sent a handshake may complete it. Subclasses
     * that know their peer window override it to reject any other sender.
     */
    protected isTrustedSender(_event: MessageEvent): boolean {
        return true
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
     * sandboxed frames) cannot be specified as a `postMessage` target origin.
     * To avoid unrestricted cross-window delivery, messages to opaque origins
     * are not sent.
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
        if (targetWindow !== window) {
            this._logger.warn(
                "Can't send the message as an opaque origin is only reachable on this window."
            )
            return false
        }
        this._logger.warn(
            "Can't send the message because opaque origin requires unrestricted target origin ('*')."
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

export class ParentWindowOriginManager extends OriginManager {
    protected readonly messageToReceive =
        WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN_ACK

    constructor(options?: OriginManagerConstructor) {
        super(options)
        this.loadOrigins()
    }

    /**
     * Stops polling once an ACK is received for a tracked origin.
     */
    protected readonly classHandshakeCallback = (event: MessageEvent) => {
        const associatedIntervalID = this.intervalMap.get(event.origin)
        if (associatedIntervalID) {
            clearInterval(associatedIntervalID)
            this.intervalMap.delete(event.origin)
        }
    }

    private intervalMap = new Map<
        Location['origin'],
        ReturnType<typeof setInterval>
    >()

    /**
     * Starts periodically broadcasting handshake messages to the child origin.
     */
    private poll(origin: Location['origin']) {
        const intervalID = setInterval(() => {
            this.handshake({
                origin,
            })
        }, 500)
        this.intervalMap.set(origin, intervalID)
    }

    /**
     * Sends a message from the parent window to a trusted origin. If the connection hasn't been established yet, poll for handshake and postMessage upon success. Post message to all trusted origins if none were specified.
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
                    'No given origin is trusted, looping over all trusted origins instead'
                )
            }
            this.postMessageFactory({
                origin: origin ?? '',
            })(message)
            return
        }

        if (!origin) {
            this._logger.warn(
                'No origin given and no origin trusted to post the message, skipping...',
                { message }
            )
            return
        }
        if (origin === OPAQUE_ORIGIN) {
            // A handshake can't name an opaque origin, so it can only be
            // trusted up front, through the `trustedOrigins` option.
            this._logger.warn(
                "Can't send the message as an opaque origin can't complete a handshake.",
                { message }
            )
            return
        }
        // origin not registered as trusted
        const eventListener = this.listenerFactory(() => {
            const sent = this.postMessageFactory({
                window,
                origin,
            })(message)
            if (sent) window.removeEventListener('message', eventListener)
        })
        window.addEventListener('message', eventListener)
        this.poll(origin)
    }
}

export class ChildWindowOriginManager extends OriginManager {
    protected readonly messageToReceive =
        WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN

    private readonly parentWindow: Window | null
    private readonly pendingMessages: unknown[] = []
    private pendingMessageTimeout: ReturnType<typeof setTimeout> | undefined

    constructor(
        childOptions?: {
            /**
             * The window allowed to complete the handshake. Defaults to
             * `window.opener`; `null` means there is no parent.
             */
            parentWindow?: Window | null
        } & OriginManagerConstructor
    ) {
        super(childOptions)
        this.parentWindow =
            childOptions?.parentWindow === undefined
                ? (window.opener ?? null)
                : childOptions.parentWindow
        this.loadOrigins()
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
     */
    protected override isTrustedSender(event: MessageEvent): boolean {
        return this.parentWindow !== null && event.source === this.parentWindow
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

    override removeListener() {
        super.removeListener()
        this.pendingMessages.length = 0
        if (this.pendingMessageTimeout !== undefined) {
            clearTimeout(this.pendingMessageTimeout)
            this.pendingMessageTimeout = undefined
        }
    }

    /**
     * Sends to the parent window, queuing originless messages until an origin is trusted.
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
                    message,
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
                }, HANDSHAKE_TIMEOUT_MS)
            }
            return
        }
        this.postMessageFactory({
            window: this.parentWindow,
            ...(origin ? { origin } : {}),
        })(message)
    }
}
