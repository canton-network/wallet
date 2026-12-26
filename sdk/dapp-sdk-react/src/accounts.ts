// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { Wallet } from '@canton-network/dapp-sdk'

const isWallet = (value: unknown): value is Wallet =>
    typeof value === 'object' &&
    value !== null &&
    'partyId' in value &&
    typeof value.partyId === 'string'

/**
 * Some wallets send a single `Wallet` where CIP-103 expects an array.
 * Returns an array either way, without entries that have no `partyId`,
 * and an empty one for anything else.
 */
export function normalizeAccounts(value: unknown): Wallet[] {
    if (Array.isArray(value)) return value.filter(isWallet)
    if (isWallet(value)) return [value]
    return []
}
