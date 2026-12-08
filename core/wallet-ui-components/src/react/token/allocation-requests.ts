// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type {
    AllocationRequestView,
    AllocationView,
    SettlementInfo,
    TransferLeg,
} from '@canton-network/core-token-standard'
import type { PrettyContract } from '@canton-network/core-tx-parser'
import { Decimal } from 'decimal.js'

import {
    getInstrumentKey,
    type AggregatedHolding,
} from './aggregate-holdings.ts'

/** A transfer leg of a request, with the allocations made for it. */
export interface AllocationLeg {
    transferLegId: string
    transferLeg: TransferLeg
    allocations: PrettyContract<AllocationView>[]
}

/** A v1 allocation request, with the legs a party sends or receives. */
export interface AllocationRequest {
    contractId: string
    settlement: SettlementInfo
    transferLegs: AllocationLeg[]
}

export type AllocationLegAction = 'Allocate' | 'Withdraw'

// Allocation requests and allocations are returned as separate contracts.
// Use the executor, settlement reference and transfer leg ID as a stable
// join key so each request leg can be decorated with any allocations
// already created. Two venues can use the same reference.
function allocationKey(settlement: SettlementInfo, transferLegId: string) {
    return JSON.stringify([
        settlement.executor,
        settlement.settlementRef.id,
        settlement.settlementRef.cid,
        transferLegId,
    ])
}

/**
 * The v1 requests with a leg that `partyId` sends or receives, each leg
 * joined to its allocations, the earliest `allocateBefore` first.
 */
export function allocationRequests(
    partyId: string,
    requests: readonly PrettyContract<AllocationRequestView>[],
    allocations: readonly PrettyContract<AllocationView>[]
): AllocationRequest[] {
    const byLeg = new Map<string, PrettyContract<AllocationView>[]>()
    for (const { interfaceViewValue } of requests) {
        const { settlement, transferLegs } = interfaceViewValue
        for (const transferLegId in transferLegs) {
            byLeg.set(allocationKey(settlement, transferLegId), [])
        }
    }
    for (const allocation of allocations) {
        const { settlement, transferLegId } =
            allocation.interfaceViewValue.allocation
        byLeg.get(allocationKey(settlement, transferLegId))?.push(allocation)
    }

    return requests
        .map(({ contractId, interfaceViewValue }) => {
            const { settlement, transferLegs } = interfaceViewValue
            const legs = Object.entries(
                transferLegs as Record<string, TransferLeg>
            )
                .filter(
                    ([, transferLeg]) =>
                        transferLeg.sender === partyId ||
                        transferLeg.receiver === partyId
                )
                .map(([transferLegId, transferLeg]) => ({
                    transferLegId,
                    transferLeg,
                    allocations:
                        byLeg.get(allocationKey(settlement, transferLegId)) ??
                        [],
                }))
            return { contractId, settlement, transferLegs: legs }
        })
        .filter((request) => request.transferLegs.length > 0)
        .sort(
            (left, right) =>
                Date.parse(left.settlement.allocateBefore) -
                Date.parse(right.settlement.allocateBefore)
        )
}

/**
 * What `partyId` can do on `leg`: only its sender acts. It can allocate
 * the leg until `allocateBefore`, and withdraw the allocation it made.
 */
export function allocationLegAction(
    partyId: string,
    { allocateBefore }: Pick<SettlementInfo, 'allocateBefore'>,
    leg: AllocationLeg,
    now: number = Date.now()
): AllocationLegAction | undefined {
    if (leg.transferLeg.sender !== partyId) return undefined
    if (leg.allocations.length > 0) return 'Withdraw'
    return Date.parse(allocateBefore) > now ? 'Allocate' : undefined
}

/**
 * The legs `partyId` still has to allocate whose amount is more than its
 * available holdings of the instrument.
 */
export function getInsufficientLegIds(
    partyId: string,
    legs: readonly AllocationLeg[],
    availableHoldings: readonly AggregatedHolding[]
): Set<string> {
    return legs.reduce((insufficientLegIds, leg) => {
        if (leg.transferLeg.sender !== partyId || leg.allocations.length) {
            return insufficientLegIds
        }

        const availableAmount =
            availableHoldings.find(
                (holding) =>
                    getInstrumentKey(holding.instrumentId) ===
                    getInstrumentKey(leg.transferLeg.instrumentId)
            )?.availableAmount ?? '0'

        if (new Decimal(availableAmount).lt(leg.transferLeg.amount)) {
            insufficientLegIds.add(leg.transferLegId)
        }

        return insufficientLegIds
    }, new Set<string>())
}
