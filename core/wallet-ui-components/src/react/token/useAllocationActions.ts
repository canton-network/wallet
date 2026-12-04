// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { AllocationSpecification } from '@canton-network/core-token-standard'
import type { PartyId } from '@canton-network/core-types'
import {
    useMutation,
    useQueryClient,
    type QueryClient,
} from '@tanstack/react-query'

import { tokenQueryKeys } from './query-keys.ts'
import { useTokenContext } from './useTokenContext.ts'
import { refreshTransactionHistory } from './useTransactionHistory.ts'

export interface CreateAllocationArgs {
    party: PartyId
    allocationSpecification: AllocationSpecification
}

export interface WithdrawAllocationArgs {
    party: PartyId
    contractId: string
    instrumentId: { admin: PartyId; id: string }
}

const refreshParty = (queryClient: QueryClient, party: string) =>
    Promise.all([
        queryClient.invalidateQueries({
            queryKey: tokenQueryKeys.allocations.forParty(party),
        }),
        queryClient.invalidateQueries({
            queryKey: tokenQueryKeys.holdings.forParty(party),
        }),
        refreshTransactionHistory(queryClient),
    ])

/** Allocates a v1 transfer leg that `party` sends. */
export const useCreateAllocation = () => {
    const { client } = useTokenContext()
    const queryClient = useQueryClient()

    return useMutation({
        mutationFn: async ({
            party,
            allocationSpecification,
        }: CreateAllocationArgs) => {
            if (!client) {
                throw new Error('The token client is not ready')
            }
            await client.token.allocation.create({
                partyId: party,
                allocationSpecification,
            })
        },
        onSuccess: (_, { party }) => refreshParty(queryClient, party),
    })
}

/** Withdraws a v1 allocation that `party` made. */
export const useWithdrawAllocation = () => {
    const { client } = useTokenContext()
    const queryClient = useQueryClient()

    return useMutation({
        mutationFn: async ({
            party,
            contractId,
            instrumentId,
        }: WithdrawAllocationArgs) => {
            if (!client) {
                throw new Error('The token client is not ready')
            }
            await client.token.allocation.withdraw({
                partyId: party,
                contractId,
                instrumentId,
            })
        },
        onSuccess: (_, { party }) => refreshParty(queryClient, party),
    })
}
