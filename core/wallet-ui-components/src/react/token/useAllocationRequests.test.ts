// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { AllocationRequestView } from '@canton-network/core-token-standard'
import type { PrettyContract } from '@canton-network/core-tx-parser'
import { describe, expect, it } from 'vitest'

import { alice, amulet, bob } from './__tests__/fixtures.ts'
import { joinAllocationReads } from './useAllocationRequests.ts'

const transferLeg = {
    sender: alice,
    receiver: bob,
    amount: '5',
    instrumentId: amulet,
    meta: { values: {} },
}

const request = {
    contractId: 'request-1',
    interfaceViewValue: {
        settlement: {
            executor: 'venue::1220',
            settlementRef: { id: 'trade-1', cid: null },
            requestedAt: '2026-01-01T00:00:00.000Z',
            allocateBefore: '2026-01-02T00:00:00.000Z',
            settleBefore: '2026-01-03T00:00:00.000Z',
            meta: { values: {} },
        },
        transferLegs: { 'leg-1': transferLeg },
        meta: { values: {} },
    },
} as unknown as PrettyContract<AllocationRequestView>

const loaded = <T>(data: T[]) => ({ data, isLoading: false, error: null })

const unallocated = [
    {
        contractId: 'request-1',
        settlement: request.interfaceViewValue.settlement,
        transferLegs: [
            { transferLegId: 'leg-1', transferLeg, allocations: [] },
        ],
    },
]

describe('joinAllocationReads', () => {
    it('shows no requests while the allocations are loading, so no leg looks unallocated', () => {
        expect(
            joinAllocationReads(alice, loaded([request]), {
                data: undefined,
                isLoading: true,
                error: null,
            })
        ).toEqual({ requests: [], isLoading: true, error: null })
    })

    it('joins the requests once both reads have loaded, without allocations', () => {
        expect(
            joinAllocationReads(alice, loaded([request]), loaded([]))
        ).toEqual({ requests: unallocated, isLoading: false, error: null })
    })

    it('keeps the cached requests and reports the error when a refetch fails', () => {
        const error = new Error('allocations unavailable')

        expect(
            joinAllocationReads(alice, loaded([request]), {
                data: [],
                isLoading: false,
                error,
            })
        ).toEqual({ requests: unallocated, isLoading: false, error })
    })
})
