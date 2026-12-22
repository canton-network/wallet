// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

export const HANDSHAKE_TIMEOUT_MS = 10_000

/** What `location.origin` reads on pages with an opaque origin. */
export const OPAQUE_ORIGIN = 'null'

export type OriginManagerConstructor = {
    readonly userHandshakeCallback?: (event: MessageEvent) => void
    /**
     * Origins trusted up front without a handshake, e.g. the page's own
     * origin when messaging the same window from a content script.
     */
    readonly trustedOrigins?: readonly Location['origin'][]
    readonly logger?: Console
}
