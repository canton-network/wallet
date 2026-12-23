// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { WalletEvent } from '@canton-network/core-types'

/**
 * The dApp origin the tests use as the opener and as the current origin.
 *
 * Kept apart from `test-helpers.ts`, which imports the UI components, so that
 * `vi.mock` factories and `vi.hoisted` blocks can import it cheaply.
 */
export const TEST_ORIGIN = 'https://app.example'

/**
 * The handshake a dApp window sends to the gateway popup, as sent by `source`.
 *
 * Only the opener may complete the handshake, and `MessageEvent` only accepts
 * a real window as `source`, so the stubbed opener is set on the event itself.
 */
export function handshakeFrom(
    source: unknown,
    origin: string = TEST_ORIGIN
): MessageEvent {
    const event = new MessageEvent('message', {
        data: { type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN, origin },
        origin,
    })
    Object.defineProperty(event, 'source', { value: source })
    return event
}
