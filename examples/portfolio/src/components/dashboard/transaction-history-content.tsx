// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    getEmptyMessage,
    type TransactionFilter,
    type TransactionHistoryEntry,
} from '@canton-network/core-wallet-ui-components/react/token'
import {
    Alert,
    Box,
    Skeleton,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    Typography,
} from '@mui/material'
import { useState } from 'react'
import { useInView } from 'react-intersection-observer'

import { TransactionHistoryRow } from './transaction-history-row.tsx'

interface TransactionHistoryContentProps {
    filter: TransactionFilter
    walletId: string
    entries: TransactionHistoryEntry[]
    totalLoadedTransactions: number
    isLoading: boolean
    isError: boolean
    error: Error | null
    hasNextPage: boolean
    /** Any history read is running, a refresh included. */
    isFetching: boolean
    isFetchingNextPage: boolean
    onLoadMore: () => void
}

// The date has a fixed width so it is never cut off. The percentages add up to
// 100% and share the remaining width
const TRANSACTION_HISTORY_COLUMNS = [
    { id: 'type', label: 'Activity', width: '22%' },
    { id: 'asset', label: 'Asset', width: '16%' },
    { id: 'amount', label: 'Amount', width: '16%' },
    { id: 'date', label: 'Date', width: '184px' },
    { id: 'update-id', label: 'Update ID', width: '26%' },
    { id: 'counterparty', label: 'Counterparty', width: '20%' },
] as const

const TRANSACTION_HISTORY_COLUMN_COUNT = TRANSACTION_HISTORY_COLUMNS.length

const headerCellSx = {
    px: 2,
    py: 2,
    bgcolor: 'background.paper',
    color: 'text.secondary',
    fontSize: 13,
    fontWeight: 700,
    letterSpacing: 0.2,
    textTransform: 'uppercase',
    whiteSpace: 'nowrap',
}

export function TransactionHistoryContent({
    filter,
    walletId,
    entries,
    totalLoadedTransactions,
    isLoading,
    isError,
    error,
    hasNextPage,
    isFetching,
    isFetchingNextPage,
    onLoadMore,
}: TransactionHistoryContentProps) {
    const [scrollRoot, setScrollRoot] = useState<HTMLDivElement | null>(null)
    const canAutoLoadMore = hasNextPage && !isFetching && !isLoading
    const { ref: sentinelRef } = useInView({
        root: scrollRoot,
        rootMargin: '120px 0px',
        skip: !scrollRoot || !canAutoLoadMore,
        onChange: (inView) => {
            if (inView && canAutoLoadMore) {
                onLoadMore()
            }
        },
    })

    if (isError) {
        return (
            <Alert severity="error">
                {error?.message ?? 'Unable to load transaction history.'}
            </Alert>
        )
    }

    return (
        <TableContainer
            ref={setScrollRoot}
            sx={{
                maxHeight: 960,
                overflow: 'auto',
                bgcolor: 'background.paper',
                border: (theme) => `1px solid ${theme.palette.divider}`,
                borderRadius: 1,
                scrollbarWidth: 'none',
                msOverflowStyle: 'none',
                '&::-webkit-scrollbar': {
                    width: 0,
                    height: 0,
                },
            }}
        >
            <Table
                stickyHeader
                aria-label="Transaction history"
                sx={{ minWidth: 1040, tableLayout: 'fixed' }}
            >
                <colgroup>
                    {TRANSACTION_HISTORY_COLUMNS.map((column) => (
                        <col key={column.id} style={{ width: column.width }} />
                    ))}
                </colgroup>
                <TableHead>
                    <TableRow>
                        {TRANSACTION_HISTORY_COLUMNS.map((column) => (
                            <TableCell key={column.id} sx={headerCellSx}>
                                {column.label}
                            </TableCell>
                        ))}
                    </TableRow>
                </TableHead>
                <TableBody>
                    {isLoading ? (
                        <TransactionHistorySkeletonRows />
                    ) : entries.length === 0 ? (
                        <TransactionHistoryMessageRow>
                            {getEmptyMessage({
                                filter,
                                hasMoreHistory: hasNextPage,
                                totalLoadedTransactions,
                            })}
                        </TransactionHistoryMessageRow>
                    ) : (
                        entries.map((entry) => (
                            <TransactionHistoryRow
                                key={`${entry.transaction.updateId}:${entry.eventIndex}`}
                                entry={entry}
                                walletId={walletId}
                            />
                        ))
                    )}

                    <TableRow aria-hidden="true">
                        <TableCell
                            ref={sentinelRef}
                            colSpan={TRANSACTION_HISTORY_COLUMN_COUNT}
                            sx={{ height: 1, p: 0, border: 0 }}
                        />
                    </TableRow>

                    {hasNextPage && isFetchingNextPage ? (
                        <TransactionHistoryMessageRow muted>
                            Loading more transactions…
                        </TransactionHistoryMessageRow>
                    ) : !hasNextPage && !isLoading && entries.length > 0 ? (
                        <TransactionHistoryMessageRow muted>
                            No more transactions to load
                        </TransactionHistoryMessageRow>
                    ) : null}
                </TableBody>
            </Table>
        </TableContainer>
    )
}

function TransactionHistorySkeletonRows() {
    return (
        <>
            {Array.from({ length: 5 }, (_, rowIndex) => (
                <TableRow key={rowIndex}>
                    {TRANSACTION_HISTORY_COLUMNS.map((column, cellIndex) => (
                        <TableCell key={column.id} sx={{ px: 2, py: 2.5 }}>
                            <Skeleton
                                variant="text"
                                width={cellIndex < 3 ? 88 : '76%'}
                            />
                        </TableCell>
                    ))}
                </TableRow>
            ))}
        </>
    )
}

function TransactionHistoryMessageRow({
    children,
    muted = false,
}: {
    children: string
    muted?: boolean
}) {
    return (
        <TableRow>
            <TableCell
                colSpan={TRANSACTION_HISTORY_COLUMN_COUNT}
                sx={{ px: 3, py: 3, borderBottom: 0 }}
            >
                <Box
                    sx={{
                        minHeight: 48,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                    }}
                >
                    <Typography
                        variant="body2"
                        color={muted ? 'text.secondary' : 'text.primary'}
                        aria-live={muted ? 'polite' : undefined}
                    >
                        {children}
                    </Typography>
                </Box>
            </TableCell>
        </TableRow>
    )
}
