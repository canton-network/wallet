// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { WalletEvent } from '@canton-network/core-types'

import { HANDSHAKE_TIMEOUT_MS, OPAQUE_ORIGIN } from './common.ts'
import { OriginManager } from './manager.ts'

export class ParentWindowOriginManager extends OriginManager {
    protected readonly messageToReceive =
        WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN_ACK
    /** Origins this window sent a handshake to and awaits an ACK from. */
    private readonly originsExpectedToRespond = new Set<Location['origin']>()

    /** Handshake polling interval and its timeout, per origin being polled. */
    private pollingMap = new Map<
        Location['origin'],
        {
            timeout: ReturnType<typeof setTimeout>
            interval: ReturnType<typeof setInterval>
        }
    >()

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
        this.stopPolling(event.origin)
    }

    /**
     * Clears the polling interval and timeout of the origin, if it is polled.
     */
    private stopPolling(origin: Location['origin']) {
        const polling = this.pollingMap.get(origin)
        if (!polling) return
        clearInterval(polling.interval)
        clearTimeout(polling.timeout)
        this.pollingMap.delete(origin)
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
                    'No origin given, sending to all trusted origins'
                )
            }
            this.postMessageFactory({
                origin: origin ?? '',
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

        if (this.pollingMap.has(origin)) {
            this._logger.warn('Already polling provided origin, skipping...', {
                origin,
            })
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

        // Every 500 ms, posts a handshake to this window, addressed to the child origin, until that origin ACKs.
        this.originsExpectedToRespond.add(origin)
        const interval = setInterval(() => {
            this.handshake({
                origin,
            })
        }, 500)
        const timeout = setTimeout(() => {
            this.stopPolling(origin)
            this._logger.warn('Polling timed out!', { origin })
        }, HANDSHAKE_TIMEOUT_MS)
        this.pollingMap.set(origin, { interval, timeout })
    }

    override removeListener() {
        super.removeListener()
        this.pollingMap.forEach((_, origin) => this.stopPolling(origin))
    }
}
