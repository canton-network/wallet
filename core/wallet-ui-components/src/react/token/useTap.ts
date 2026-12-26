// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { PartyId } from '@canton-network/core-types'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { useAmuletClient } from './AmuletContext.ts'
import { tokenQueryKeys } from './query-keys.ts'
import { refreshTransactionHistory } from './useTransactionHistory.ts'

/** Taps `amount` of Amulet for `partyId`, on a DevNet. */
export function useTap(partyId: PartyId | undefined) {
    const client = useAmuletClient()
    const queryClient = useQueryClient()

    return useMutation({
        mutationFn: async (amount: string) => {
            if (!client) throw new Error('The Amulet client is not ready')
            if (!partyId) throw new Error('No party to tap for')
            await client.amulet.tap({ partyId, amount })
        },
        // A failed tap may have executed too.
        onSettled: () => {
            void queryClient.invalidateQueries({
                queryKey: tokenQueryKeys.holdings.forParty(partyId),
            })
            void refreshTransactionHistory(queryClient)
            void queryClient.invalidateQueries({
                queryKey: tokenQueryKeys.amulet.preapprovals.forParty(partyId),
            })
        },
    })
}
