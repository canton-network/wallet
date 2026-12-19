// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    fetchTransactionHistoryPage,
    type TransactionHistoryPage,
} from '@canton-network/core-token-standard-service'
import type { PartyId } from '@canton-network/core-types'
import type { Network } from '@canton-network/core-wallet-store'

import { createLedgerProvider } from './sdk.ts'

export interface HistoryPageRequest {
    network: Network
    accessToken: string
    partyId: PartyId
    /** The ledger end when absent. */
    endInclusive?: number | undefined
}

/** Reads one page of the party's history from the network's ledger. */
export function fetchHistoryPage({
    network,
    accessToken,
    partyId,
    endInclusive,
}: HistoryPageRequest): Promise<TransactionHistoryPage> {
    return fetchTransactionHistoryPage({
        provider: createLedgerProvider({ network, accessToken }),
        partyId,
        ...(endInclusive === undefined ? {} : { endInclusive }),
    })
}
