// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { WalletEvent } from '@canton-network/core-types'

import { OPAQUE_ORIGIN, type OriginManagerConstructor } from './common.ts'
import { OriginManager } from './manager.ts'

export class ParentWindowOriginManager extends OriginManager {
    protected readonly messageToReceive =
        WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN_ACK
    /** Origins this window sent a handshake to and awaits an ACK from. */
    private readonly originsExpectedToRespond = new Set<Location['origin']>()

    constructor(options?: OriginManagerConstructor) {
        super(options)
        this.loadOrigins()
    }

    /**
     * Only an origin this window sent a handshake to may ACK it. An origin that
     * is already trusted is let through too: the handshake listener removes the
     * origin from the expected set before the listener waiting to deliver the
     * queued message sees the same ACK.
     */
    protected isTrustedSender(event: MessageEvent): boolean {
        return (
            this.originsExpectedToRespond.has(event.origin) ||
            this.trustedOrigins.has(event.origin)
        )
    }

    /**
     * Stops polling once an ACK is received for a tracked origin.
     */
    protected readonly classHandshakeCallback = (event: MessageEvent) => {
        this.originsExpectedToRespond.delete(event.origin)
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
        this.originsExpectedToRespond.add(origin)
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
