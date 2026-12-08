// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { TransactionHistoryPage } from '@canton-network/core-token-standard-service'
import {
    InfiniteQueryObserver,
    QueryClient,
    QueryClientProvider,
} from '@tanstack/react-query'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'

import { alice, createdAt } from './__tests__/fixtures.ts'
import type { TokenClient } from './client.ts'
import { tokenQueryKeys } from './query-keys.ts'
import { TokenProvider } from './TokenProvider.tsx'
import {
    joinHistoryPages,
    refreshTransactionHistory,
    useTransactionHistory,
} from './useTransactionHistory.ts'

const page = (
    beginExclusive: number,
    endInclusive: number
): TransactionHistoryPage => ({
    transactions: [],
    beginExclusive,
    endInclusive,
    beginIsLedgerStart: false,
})

describe('useTransactionHistory', () => {
    it('reads older pages without overlap and stops at the ledger start', async () => {
        const newest = {
            updateId: 'newer',
            offset: 450,
            recordTime: createdAt,
            synchronizerId: 'sync::1220',
            events: [],
        }
        const older = { ...newest, updateId: 'older', offset: 200 }
        const read = vi
            .fn<TokenClient['token']['history']['page']>()
            .mockResolvedValueOnce({
                ...page(300, 556),
                transactions: [newest],
            })
            .mockResolvedValueOnce({
                ...page(44, 300),
                transactions: [older],
                beginIsLedgerStart: true,
            })
        const client = {
            token: { history: { page: read } },
        } as unknown as TokenClient
        const queryClient = new QueryClient()
        const root = createRoot(document.createElement('div'))
        let history: ReturnType<typeof useTransactionHistory> | undefined

        function Probe() {
            history = useTransactionHistory(alice)
            return null
        }

        try {
            root.render(
                createElement(
                    QueryClientProvider,
                    { client: queryClient },
                    createElement(TokenProvider, {
                        client,
                        instruments: new Map(),
                        children: createElement(Probe),
                    })
                )
            )

            await vi.waitFor(() => expect(history?.hasNextPage).toBe(true))
            expect(joinHistoryPages(history?.data)).toEqual([newest])

            await history?.fetchNextPage()

            await vi.waitFor(() => expect(history?.hasNextPage).toBe(false))
            expect(joinHistoryPages(history?.data)).toEqual([newest, older])
            expect(read.mock.calls).toEqual([
                [{ partyId: alice, endInclusive: undefined }],
                [{ partyId: alice, endInclusive: 300 }],
            ])
        } finally {
            root.unmount()
            queryClient.clear()
        }
    })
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
