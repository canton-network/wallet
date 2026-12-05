// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type {
    AllocationRequestView,
    AllocationView,
} from '@canton-network/core-token-standard'
import type { PrettyContract } from '@canton-network/core-tx-parser'
import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

import {
    allocationRequests,
    type AllocationRequest,
} from './allocation-requests.ts'
import {
    allocationRequestsQueryOptions,
    allocationsQueryOptions,
} from './query-options.ts'
import { useTokenContext } from './useTokenContext.ts'

export interface AllocationRequestsResult {
    /**
     * Empty until both reads have data: without the allocations, a leg would
     * look unallocated. A failed refetch keeps the cached data joined.
     */
    requests: AllocationRequest[]
    isLoading: boolean
    /** The first read that failed. */
    error: Error | null
    refetch: () => void
}

interface Read<T> {
    data: readonly T[] | undefined
    isLoading: boolean
    error: Error | null
}

/** Joins the two reads once both have data, cached data included. */
export function joinAllocationReads(
    partyId: string | undefined,
    requests: Read<PrettyContract<AllocationRequestView>>,
    allocations: Read<PrettyContract<AllocationView>>
): Omit<AllocationRequestsResult, 'refetch'> {
    return {
        requests:
            partyId && requests.data && allocations.data
                ? allocationRequests(partyId, requests.data, allocations.data)
                : [],
        isLoading: requests.isLoading || allocations.isLoading,
        error: requests.error ?? allocations.error,
    }
}

/** The v1 allocation requests with a leg that `partyId` sends or receives. */
export function useAllocationRequests(
    partyId: string | undefined
): AllocationRequestsResult {
    const { client } = useTokenContext()
    const requests = useQuery(
        allocationRequestsQueryOptions({ client, partyId })
    )
    const allocations = useQuery(allocationsQueryOptions({ client, partyId }))

    const joined = useMemo(
        () =>
            joinAllocationReads(
                partyId,
                {
                    data: requests.data,
                    isLoading: requests.isLoading,
                    error: requests.error,
                },
                {
                    data: allocations.data,
                    isLoading: allocations.isLoading,
                    error: allocations.error,
                }
            ),
        [
            partyId,
            requests.data,
            requests.isLoading,
            requests.error,
            allocations.data,
            allocations.isLoading,
            allocations.error,
        ]
    )

    return {
        ...joined,
        refetch: () => {
            void requests.refetch()
            void allocations.refetch()
        },
    }
}
