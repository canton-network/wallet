// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { PartyId } from '@canton-network/core-types'

/**
 * `amulet`: Splice's `TransferPreapproval`, run by the validator.
 * `utility`: a utility registry's `TransferPreapproval`, run by its operator.
 */
export type PreapprovalKind = 'amulet' | 'utility'

export interface TapParams {
    partyId: PartyId
    /** A positive decimal. */
    amount: string
}

/** One row's preapproval for `partyId`. */
export interface PreapprovalParams {
    partyId: PartyId
    kind: PreapprovalKind
    registryPartyId: PartyId
    instrumentId: string
    /** The registry the row shows, which lists the instrument. */
    registryUrl: string
}

/** A row's status, or why it couldn't be read. */
export type PreapprovalStatus = {
    key: string
    kind: PreapprovalKind
    registryPartyId: PartyId
    instrumentId: string
    /**
     * A toggle to `enabled` executed, or may have, and doesn't show yet. It
     * waits until `deadline`, in milliseconds since the epoch.
     */
    pending?: { enabled: boolean; deadline: number }
    /** A toggle to `enabled` executed but didn't show in time. */
    notVisible?: { enabled: boolean }
    /**
     * The utility preapproval covers other instruments of the registry too,
     * so it isn't withdrawn for this one.
     */
    coversOtherInstruments?: boolean
} & (
    | { enabled: boolean; error?: undefined }
    | { error: string; enabled?: undefined }
)

// Apart from TokenClient, so that its other implementations don't change.
// Plain data only, so a proxy over runtime messaging fits. The writes
// prepare, sign and execute, and resolve once executed, not once scan or
// the ledger read shows the change.
export interface AmuletClient {
    amulet: {
        /** The network's Amulet registry, or `null` when Amulet isn't set up. */
        registryUrl(): Promise<string | null>
        /** `false` when Amulet isn't set up. */
        isDevNet(): Promise<boolean>
        tap(params: TapParams): Promise<void>
        preapproval: {
            /** Every row's status for `partyId`, in one call. */
            status(partyId: PartyId): Promise<PreapprovalStatus[]>
            enable(params: PreapprovalParams): Promise<void>
            disable(params: PreapprovalParams): Promise<void>
        }
    }
}
