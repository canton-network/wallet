// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type {
    AllocationRequestView,
    AllocationView,
    TransferLeg,
} from '@canton-network/core-token-standard'
import type { PrettyContract } from '@canton-network/core-tx-parser'
import { describe, expect, it } from 'vitest'

import { alice, amulet, bob } from './__tests__/fixtures.ts'
import {
    allocationLegAction,
    allocationRequests,
    type AllocationLeg,
} from './allocation-requests.ts'

const carol = 'carol::1220'

const settlement = {
    executor: 'venue::1220',
    settlementRef: { id: 'trade-1', cid: null },
    requestedAt: '2026-01-01T00:00:00.000Z',
    allocateBefore: '2026-01-02T00:00:00.000Z',
    settleBefore: '2026-01-03T00:00:00.000Z',
    meta: { values: {} },
}

const leg = (sender: string, receiver: string): TransferLeg => ({
    sender,
    receiver,
    amount: '5',
    instrumentId: amulet,
    meta: { values: {} },
})

const request = (
    contractId: string,
    transferLegs: Record<string, TransferLeg>,
    executor = settlement.executor
) =>
    ({
        contractId,
        interfaceViewValue: {
            settlement: { ...settlement, executor },
            transferLegs,
            meta: { values: {} },
        },
    }) as unknown as PrettyContract<AllocationRequestView>

const allocation = (
    contractId: string,
    transferLegId: string,
    executor = settlement.executor
) =>
    ({
        contractId,
        interfaceViewValue: {
            allocation: {
                settlement: { ...settlement, executor },
                transferLegId,
                transferLeg: leg(alice, bob),
            },
        },
    }) as unknown as PrettyContract<AllocationView>

describe('allocationRequests', () => {
    it('joins each leg of the party to its allocations and drops the others', () => {
        const requests = [
            request('request-1', {
                'leg-1': leg(alice, bob),
                'leg-2': leg(bob, carol),
            }),
            request('request-2', { 'leg-3': leg(bob, carol) }),
        ]

        expect(
            allocationRequests(alice, requests, [
                allocation('allocation-1', 'leg-1'),
                allocation('allocation-2', 'leg-unknown'),
            ])
        ).toEqual([
            {
                contractId: 'request-1',
                settlement,
                transferLegs: [
                    {
                        transferLegId: 'leg-1',
                        transferLeg: leg(alice, bob),
                        allocations: [allocation('allocation-1', 'leg-1')],
                    },
                ],
            },
        ])
    })

    it('keeps the allocations of two executors using the same reference apart', () => {
        const otherVenue = 'other-venue::1220'
        const requests = [
            request('request-1', { 'leg-1': leg(alice, bob) }),
            request('request-2', { 'leg-1': leg(alice, bob) }, otherVenue),
        ]

        const joined = allocationRequests(alice, requests, [
            allocation('allocation-1', 'leg-1'),
            allocation('allocation-2', 'leg-1', otherVenue),
        ])

        expect(
            Object.fromEntries(
                joined.map(({ contractId, transferLegs }) => [
                    contractId,
                    transferLegs[0]!.allocations.map((a) => a.contractId),
                ])
            )
        ).toEqual({
            'request-1': ['allocation-1'],
            'request-2': ['allocation-2'],
        })
    })
})

describe('allocationLegAction', () => {
    const before = Date.parse(settlement.allocateBefore) - 1
    const after = Date.parse(settlement.allocateBefore)
    const unallocated: AllocationLeg = {
        transferLegId: 'leg-1',
        transferLeg: leg(alice, bob),
        allocations: [],
    }
    const allocated: AllocationLeg = {
        ...unallocated,
        allocations: [allocation('allocation-1', 'leg-1')],
    }

    it('lets only the sender allocate and withdraw', () => {
        expect(
            allocationLegAction(alice, settlement, unallocated, before)
        ).toBe('Allocate')
        expect(allocationLegAction(alice, settlement, allocated, before)).toBe(
            'Withdraw'
        )
        expect(
            allocationLegAction(bob, settlement, unallocated, before)
        ).toBeUndefined()
        expect(
            allocationLegAction(bob, settlement, allocated, before)
        ).toBeUndefined()
    })

    it('stops offering Allocate once allocateBefore has passed', () => {
        expect(
            allocationLegAction(alice, settlement, unallocated, after)
        ).toBeUndefined()
        expect(allocationLegAction(alice, settlement, allocated, after)).toBe(
            'Withdraw'
        )
    })
})
