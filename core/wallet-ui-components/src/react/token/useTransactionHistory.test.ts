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

import { alice } from './__tests__/fixtures.ts'
import { tokenQueryKeys } from './query-keys.ts'
import { TokenContext } from './TokenContext.ts'
import {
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
    it('reports a token client error apart from the history read', async () => {
        const clientError = new Error('token client unavailable')
        let history: ReturnType<typeof useTransactionHistory> | undefined
        const Probe = () => {
            history = useTransactionHistory(alice)
            return null
        }
        const root = createRoot(document.createElement('div'))
        root.render(
            createElement(
                QueryClientProvider,
                { client: new QueryClient() },
                createElement(
                    TokenContext.Provider,
                    {
                        value: {
                            client: undefined,
                            instruments: new Map(),
                            isLoading: false,
                            error: clientError,
                        },
                    },
                    createElement(Probe)
                )
            )
        )

        await vi.waitFor(() => expect(history).toBeDefined())
        expect(history).toMatchObject({
            clientError,
            isError: true,
            error: clientError,
            // No history read ran, so there is none to retry.
            status: 'pending',
            fetchStatus: 'idle',
        })
        root.unmount()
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
