// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { TransactionHistoryPage } from '@canton-network/core-token-standard-service'
import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'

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
})
