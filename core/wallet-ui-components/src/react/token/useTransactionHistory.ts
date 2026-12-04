// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { TransactionHistoryPage } from '@canton-network/core-token-standard-service'
import type { Transaction } from '@canton-network/core-tx-parser'
import {
    useInfiniteQuery,
    type InfiniteData,
    type QueryClient,
} from '@tanstack/react-query'

import { tokenQueryKeys } from './query-keys.ts'
import { useTokenContext } from './useTokenContext.ts'

/** The `endInclusive` of a page. The newest page has none. */
type HistoryPageParam = number | undefined

type HistoryData = InfiniteData<TransactionHistoryPage, HistoryPageParam>

/**
 * A party's token standard history, newest first, a page at a time. Each
 * page ends where the previous one began, so the pages don't overlap.
 */
export const useTransactionHistory = (partyId: string | undefined) => {
    const { client } = useTokenContext()

    return useInfiniteQuery({
        queryKey: tokenQueryKeys.history.forParty(partyId),
        enabled: !!client && !!partyId,
        initialPageParam: undefined as HistoryPageParam,
        queryFn: ({ pageParam }) => {
            if (!client || !partyId) {
                throw new Error('The token client and party are required')
            }
            return client.token.history.page({
                partyId,
                endInclusive: pageParam,
            })
        },
        getNextPageParam: (lastPage): HistoryPageParam =>
            lastPage.beginIsLedgerStart ? undefined : lastPage.beginExclusive,
        staleTime: Infinity,
    })
}

/** The transactions of the loaded pages, newest first. */
export const joinHistoryPages = (
    data: { pages: TransactionHistoryPage[] } | undefined
): Transaction[] => data?.pages.flatMap((page) => page.transactions) ?? []

/**
 * Refetches the newest page of every history query. The older pages are
 * dropped first, so a refresh reads one page instead of every loaded one.
 */
export function refreshTransactionHistory(
    queryClient: QueryClient
): Promise<void> {
    queryClient.setQueriesData<HistoryData>(
        { queryKey: tokenQueryKeys.history.all },
        (data) =>
            data && {
                pages: data.pages.slice(0, 1),
                pageParams: data.pageParams.slice(0, 1),
            }
    )
    return queryClient.invalidateQueries({
        queryKey: tokenQueryKeys.history.all,
    })
}
