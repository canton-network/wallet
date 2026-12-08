// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { logger } from '@lib/logger'
import { queryOptions } from '@tanstack/react-query'

import { queryKeys } from './query-keys.ts'
import { useWalletSdk } from './useWalletSdk.ts'

const v2OrEmpty = async <T>(
    label: string,
    fetch: () => Promise<T[]>
): Promise<T[]> => {
    try {
        return await fetch()
    } catch (error) {
        if (
            !String((error as Error)?.message ?? error).includes(
                'TEMPLATES_OR_INTERFACES_NOT_FOUND'
            )
        )
            throw error
        logger.warn({ error }, `${label} unavailable, showing V1 only`)
        return []
    }
}

export const useAllocationRequestsV2QueryOptions = (
    party: string | undefined
) => {
    const { sdk } = useWalletSdk()

    return queryOptions({
        queryKey:
            queryKeys.walletConnection.allocationRequestsV2.forParty(party),
        enabled: !!party && !!sdk,
        queryFn: async () => {
            if (!party || !sdk) {
                throw new Error('Wallet SDK and party are required')
            }
            return v2OrEmpty('V2 Allocation Requests', () =>
                sdk.token.v2.allocation.request.pending(party)
            )
        },
    })
}

export const useAllocationsV2QueryOptions = (party: string | undefined) => {
    const { sdk } = useWalletSdk()

    return queryOptions({
        queryKey: queryKeys.walletConnection.allocationsV2.forParty(party),
        enabled: !!party && !!sdk,
        queryFn: async () => {
            if (!party || !sdk) {
                throw new Error('Wallet SDK and party are required')
            }
            return v2OrEmpty('V2 Allocation', () =>
                sdk.token.v2.allocation.pending(party)
            )
        },
    })
}

export const useAllocationInstructionsV2QueryOptions = (
    party: string | undefined
) => {
    const { sdk } = useWalletSdk()

    return queryOptions({
        queryKey:
            queryKeys.walletConnection.allocationInstructionsV2.forParty(party),
        enabled: !!party && !!sdk,
        queryFn: async () => {
            if (!party || !sdk) {
                throw new Error('Wallet SDK and party are required')
            }
            return v2OrEmpty('V2 Allocation Instruction', () =>
                sdk.token.v2.allocation.instruction.pending(party)
            )
        },
    })
}
