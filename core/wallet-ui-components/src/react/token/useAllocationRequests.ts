// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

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
    /** Empty while either read failed. */
    requests: AllocationRequest[]
    isLoading: boolean
    /**
     * The first read that failed. Without the allocations, a leg would look
     * unallocated, so neither read is shown alone.
     */
    error: Error | null
    refetch: () => void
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
    const error = requests.error ?? allocations.error

    const mapped = useMemo(
        () =>
            partyId && !error
                ? allocationRequests(
                      partyId,
                      requests.data ?? [],
                      allocations.data ?? []
                  )
                : [],
        [partyId, error, requests.data, allocations.data]
    )

    return {
        requests: mapped,
        isLoading: requests.isLoading || allocations.isLoading,
        error,
        refetch: () => {
            void requests.refetch()
            void allocations.refetch()
        },
    }
}
