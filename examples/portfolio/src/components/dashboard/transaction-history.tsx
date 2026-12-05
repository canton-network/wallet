// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    createTransactionHistoryEntries,
    FILTER_LABEL_BY_FILTER,
    filterTransactionHistoryEntries,
    joinHistoryPages,
    useTransactionHistory,
    type TransactionFilter,
} from '@canton-network/core-wallet-ui-components/react/token'
import { Box } from '@mui/material'
import { useCallback, useMemo, useState } from 'react'

import { TransactionHistoryContent } from './transaction-history-content.tsx'
import { TransactionHistoryTabs } from './transaction-history-tabs.tsx'

interface TransactionHistoryProps {
    walletId: string
}

export function TransactionHistory({ walletId }: TransactionHistoryProps) {
    const [filter, setFilter] = useState<TransactionFilter>('all')
    const history = useTransactionHistory(walletId)
    const transactions = useMemo(
        () => joinHistoryPages(history.data),
        [history.data]
    )
    const entries = useMemo(
        () => createTransactionHistoryEntries(transactions),
        [transactions]
    )
    const visibleEntries = useMemo(
        () => filterTransactionHistoryEntries(entries, walletId, filter),
        [entries, walletId, filter]
    )
    const handleLoadMore = useCallback(() => {
        // Don't cancel a refresh that started meanwhile.
        void history.fetchNextPage({ cancelRefetch: false })
    }, [history])
    const handleRetry = useCallback(() => {
        void history.refetch()
    }, [history])

    return (
        <Box>
            <Box
                sx={{
                    display: 'flex',
                    alignItems: { xs: 'stretch', md: 'end' },
                    justifyContent: 'space-between',
                    gap: 2,
                    mb: 2,
                    borderBottom: (theme) =>
                        `1px solid ${theme.palette.divider}`,
                    flexDirection: { xs: 'column', md: 'row' },
                }}
            >
                <TransactionHistoryTabs value={filter} onChange={setFilter} />
            </Box>

            <Box
                component="section"
                aria-label={`${FILTER_LABEL_BY_FILTER[filter]} transaction history`}
            >
                <TransactionHistoryContent
                    filter={filter}
                    walletId={walletId}
                    entries={visibleEntries}
                    totalLoadedTransactions={entries.length}
                    isLoading={history.isLoading && entries.length === 0}
                    // Offline, the first read pauses instead of loading.
                    isWaitingForConnection={
                        history.isPending && history.isPaused
                    }
                    clientError={history.clientError}
                    isError={history.isError}
                    error={history.error}
                    isFetchNextPageError={history.isFetchNextPageError}
                    onRetry={handleRetry}
                    hasNextPage={history.hasNextPage ?? false}
                    isFetching={history.isFetching}
                    isFetchingNextPage={history.isFetchingNextPage}
                    onLoadMore={handleLoadMore}
                />
            </Box>
        </Box>
    )
}
