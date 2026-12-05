// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { TransactionHistoryPage } from '@canton-network/core-token-standard-service'
import { InfiniteQueryObserver, QueryClient } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'

import { alice } from './__tests__/fixtures.ts'
import { tokenQueryKeys } from './query-keys.ts'
import { refreshTransactionHistory } from './useTransactionHistory.ts'

const page = (
    beginExclusive: number,
    endInclusive: number
): TransactionHistoryPage => ({
    transactions: [],
    beginExclusive,
    endInclusive,
    beginIsLedgerStart: false,
})

describe('refreshTransactionHistory', () => {
    it('keeps the newest page only and marks the history stale', async () => {
        const queryClient = new QueryClient()
        const queryKey = tokenQueryKeys.history.forParty(alice)
        queryClient.setQueryData(queryKey, {
            pages: [page(300, 556), page(44, 300)],
            pageParams: [undefined, 300],
        })

        await refreshTransactionHistory(queryClient)

        expect(queryClient.getQueryData(queryKey)).toEqual({
            pages: [page(300, 556)],
            pageParams: [undefined],
        })
        expect(queryClient.getQueryState(queryKey)?.isInvalidated).toBe(true)
    })

    it('rereads a first page that was still being read', async () => {
        const queryClient = new QueryClient()
        const queryKey = tokenQueryKeys.history.forParty(alice)
        const reads = [
            Promise.withResolvers<TransactionHistoryPage>(),
            Promise.withResolvers<TransactionHistoryPage>(),
        ]
        const queryFn = vi
            .fn<() => Promise<TransactionHistoryPage>>()
            .mockReturnValueOnce(reads[0].promise)
            .mockReturnValueOnce(reads[1].promise)
        const observer = new InfiniteQueryObserver(queryClient, {
            queryKey,
            queryFn,
            initialPageParam: undefined as number | undefined,
            getNextPageParam: () => undefined,
            staleTime: Infinity,
        })
        const unsubscribe = observer.subscribe(() => {})
        expect(queryFn).toHaveBeenCalledTimes(1)

        // The first read began before the write; the refresh reads again.
        const refreshed = refreshTransactionHistory(queryClient)
        reads[0].resolve(page(300, 556))
        await vi.waitFor(() => expect(queryFn).toHaveBeenCalledTimes(2))
        reads[1].resolve(page(300, 557))
        await refreshed

        expect(queryClient.getQueryData(queryKey)).toEqual({
            pages: [page(300, 557)],
            pageParams: [undefined],
        })
        unsubscribe()
    })
})
