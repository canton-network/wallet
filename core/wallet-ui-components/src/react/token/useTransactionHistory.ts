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
 * `isLoading`, `isError` and `error` include the token client's.
 * `clientError` is the token client's error alone: no history read can
 * recover from it, so a caller can tell it apart from a failed read.
 */
export const useTransactionHistory = (partyId: string | undefined) => {
    const {
        client,
        isLoading: isClientLoading,
        error: clientError,
    } = useTokenContext()

    const query = useInfiniteQuery({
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
        // A refetch rereads every loaded page, so the history doesn't poll.
        // It refreshes after the token writes and on `txChanged` instead.
        staleTime: Infinity,
        refetchInterval: false,
        refetchOnWindowFocus: false,
    })

    return {
        ...query,
        isLoading: isClientLoading || query.isLoading,
        isError: !!clientError || query.isError,
        error: clientError ?? query.error,
        clientError,
    }
}

/** The transactions of the loaded pages, newest first. */
export const joinHistoryPages = (
    data: { pages: TransactionHistoryPage[] } | undefined
): Transaction[] => data?.pages.flatMap((page) => page.transactions) ?? []

/**
 * Refetches the newest page of every history query. The older pages are
 * dropped first, so a refresh reads one page instead of every loaded one.
 * A read in flight is cancelled first: it may have started before the
 * change, and the refetch would otherwise reuse it.
 */
export async function refreshTransactionHistory(
    queryClient: QueryClient
): Promise<void> {
    await queryClient.cancelQueries({ queryKey: tokenQueryKeys.history.all })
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
