// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    refreshTransactionHistory,
    tokenQueryKeys,
} from '@canton-network/core-wallet-ui-components/react/token'
import type { QueryClient } from '@tanstack/react-query'

const walletConnection = ['walletConnection'] as const

export const queryKeys = {
    walletConnection: {
        all: walletConnection,

        walletSdk: {
            all: [...walletConnection, 'walletSdk'] as const,
            forConfig: ({
                tokenVersion,
                registryUrls,
            }: {
                tokenVersion: number
                registryUrls: readonly string[]
            }) =>
                [
                    ...walletConnection,
                    'walletSdk',
                    tokenVersion,
                    registryUrls,
                ] as const,
        },

        allocationsV2: {
            forParty: (party: string | undefined) =>
                [...walletConnection, 'allocations', 'v2', party] as const,
        },

        allocationRequestsV2: {
            forParty: (party: string | undefined) =>
                [
                    ...walletConnection,
                    'allocationRequests',
                    'v2',
                    party,
                ] as const,
        },
        allocationInstructionsV2: {
            forParty: (party: string | undefined) =>
                [
                    ...walletConnection,
                    'allocationInstructions',
                    'v2',
                    party,
                ] as const,
        },
    },

    instruments: {
        all: ['instruments'] as const,
        forRegistry: (party: string, url: string) =>
            ['instruments', party, url] as const,
    },

    registries: {
        all: ['registries'] as const,
    },

    registryInfo: {
        all: ['registryInfo'] as const,
        forRegistry: (url: string) => ['registryInfo', url] as const,
    },
}

export function invalidateAllocationQueries(
    queryClient: QueryClient,
    party: string
) {
    const keys = queryKeys.walletConnection
    return Promise.all([
        ...[
            // V1
            tokenQueryKeys.allocations.forParty(party),
            // V2 (version before party: ['…', 'v2', party])
            keys.allocationRequestsV2.forParty(party),
            keys.allocationsV2.forParty(party),
            keys.allocationInstructionsV2.forParty(party),
            // Effects of any allocation action
            tokenQueryKeys.holdings.all,
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
        refreshTransactionHistory(queryClient),
    ])
}
