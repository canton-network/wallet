// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { Logger } from '@logtape/logtape'

/** Default of the `handshakeTimeoutMs` option. */
export const DEFAULT_HANDSHAKE_TIMEOUT_MS = 10_000

/** What `location.origin` reads on pages with an opaque origin. */
export const OPAQUE_ORIGIN = 'null'

export type OriginManagerConstructor = {
    /**
     * Called with the event of every handshake message the manager accepts,
     * after it trusts the sender's origin. The parent accepts every ACK from
     * an origin it polls or trusts, repeats included; the child accepts one
     * handshake.
     */
    readonly userHandshakeCallback?: (event: MessageEvent) => void
    /**
     * Origins trusted up front without a handshake, e.g. the page's own
     * origin when messaging the same window from a content script. Empty
     * strings are ignored.
     */
    readonly trustedOrigins?: readonly Location['origin'][]
    /**
     * How long, in milliseconds, the parent polls an origin for an ACK, and
     * the child queues messages waiting for the parent's handshake, before
     * giving up. Defaults to 10 seconds. The parent sends its first handshake
     * after 500 ms, so it needs a longer timeout than that.
     */
    readonly handshakeTimeoutMs?: number
    /**
     * LogTape logger for the manager's info and warning logs. Defaults to the
     * `['core', 'origin-manager']` category, which logs nothing until the app
     * configures LogTape.
     */
    readonly logger?: Logger
}
