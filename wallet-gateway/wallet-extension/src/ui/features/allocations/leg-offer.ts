// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    allocationLegAction,
    getInsufficientLegIds,
    type AllocationLeg,
    type AllocationLegAction,
    type AllocationRequest,
    type useAggregatedHoldings,
} from '@canton-network/core-wallet-ui-components/react/token'

export type Holdings = Pick<
    ReturnType<typeof useAggregatedHoldings>,
    'instruments' | 'isLoading' | 'isError'
>

/** Why Allocate can't be chosen now. */
export type AllocateBlock = 'loading' | 'unavailable' | 'insufficient'

export interface LegOffer {
    action: AllocationLegAction | undefined
    /** Set when `action` is Allocate and can't be chosen now. */
    blocked?: AllocateBlock
}

/**
 * What `partyId` can do on `leg` now. Allocate waits for the party's
 * holdings and needs enough of the instrument; Withdraw doesn't.
 */
export function legOffer(
    partyId: string,
    request: AllocationRequest,
    leg: AllocationLeg,
    holdings: Holdings
): LegOffer {
    const action = allocationLegAction(partyId, request.settlement, leg)
    if (action !== 'Allocate') return { action }
    if (holdings.isLoading) return { action, blocked: 'loading' }
    if (holdings.isError) return { action, blocked: 'unavailable' }
    const insufficient = getInsufficientLegIds(
        partyId,
        [leg],
        holdings.instruments
    ).has(leg.transferLegId)
    return insufficient ? { action, blocked: 'insufficient' } : { action }
}
