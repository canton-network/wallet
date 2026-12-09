// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    fetchUtilityOperator,
    listUtilityPreapprovals,
    type UtilityPreapprovalContract,
} from '@canton-network/core-token-standard-service'
import type { PartyId } from '@canton-network/core-types'
import type { Network } from '@canton-network/core-wallet-store'

import { createLedgerProvider } from './sdk.ts'

/** The reads of a utility registry's preapprovals. Tests pass a fake. */
export interface UtilityPreapprovals {
    /** The registry's operator party. */
    operator(registryUrl: string): Promise<PartyId>
    /** The receiver's utility preapprovals. */
    list(
        ledger: { network: Network; accessToken: string },
        receiver: PartyId
    ): Promise<UtilityPreapprovalContract[]>
}

export const utilityPreapprovals: UtilityPreapprovals = {
    operator: fetchUtilityOperator,
    list: (ledger, receiver) =>
        listUtilityPreapprovals(createLedgerProvider(ledger), receiver),
}
