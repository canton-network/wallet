// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { Wallet } from '@canton-network/dapp-sdk'

/**
 * Some wallets send a single `Wallet` where CIP-103 expects an array.
 * Returns an array either way, and an empty one for anything else.
 */
export function normalizeAccounts(value: unknown): Wallet[] {
    if (Array.isArray(value)) return value as Wallet[]
    if (
        typeof value === 'object' &&
        value !== null &&
        'partyId' in value &&
        typeof value.partyId === 'string'
    ) {
        return [value as Wallet]
    }
    return []
}
