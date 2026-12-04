// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { CopyButton } from '@canton-network/core-wallet-ui-components/react'
import {
    createTransactionHistoryEntries,
    FILTER_LABEL_BY_FILTER,
    filterTransactionHistoryEntries,
    formatDisplayAmount,
    getEmptyMessage,
    getTransactionDisplay,
    joinHistoryPages,
    refreshTransactionHistory,
    useTransactionHistory,
    type BalanceEffect,
    type TransactionDisplay,
    type TransactionFilter,
    type TransactionHistoryEntry,
} from '@canton-network/core-wallet-ui-components/react/token'
import ExpandLess from '@mui/icons-material/ExpandLess'
import ExpandMore from '@mui/icons-material/ExpandMore'
import Refresh from '@mui/icons-material/Refresh'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Collapse from '@mui/material/Collapse'
import Divider from '@mui/material/Divider'
import IconButton from '@mui/material/IconButton'
import List from '@mui/material/List'
import ListItem from '@mui/material/ListItem'
import ListItemButton from '@mui/material/ListItemButton'
import Stack from '@mui/material/Stack'
import Tab from '@mui/material/Tab'
import Tabs from '@mui/material/Tabs'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import { useQueryClient } from '@tanstack/react-query'
import { Fragment, useMemo, useState, type ReactNode } from 'react'

import { PageLoader } from '@/ui/components/feedback.tsx'
import { PartyPage } from '@/ui/components/PartyPage.tsx'
import { useSymbol } from '@/ui/features/transfers/index.ts'

import { loadMore } from './load-more.ts'
import { shortenId } from './shorten-id.ts'

const FILTERS: TransactionFilter[] = ['all', 'received', 'sent']

const AMOUNT_COLOR = {
    credit: 'success.main',
    debit: 'error.main',
    none: 'text.secondary',
} as const satisfies Record<BalanceEffect, string>

const entryKey = ({ transaction, eventIndex }: TransactionHistoryEntry) =>
    `${transaction.updateId}:${eventIndex}`

export function HistoryPage() {
    return (
        <PartyPage heading="Transaction history">
            {(partyId) => <History partyId={partyId} />}
        </PartyPage>
    )
}

function History({ partyId }: { partyId: string }) {
    const queryClient = useQueryClient()
    const history = useTransactionHistory(partyId)
    const [filter, setFilter] = useState<TransactionFilter>('all')
    const [expanded, setExpanded] = useState<string>()
    const [loadingMore, setLoadingMore] = useState(false)

    const entries = useMemo(
        () => createTransactionHistoryEntries(joinHistoryPages(history.data)),
        [history.data]
    )
    const rows = useMemo(
        () => filterTransactionHistoryEntries(entries, partyId, filter),
        [entries, partyId, filter]
    )

    // A chunk can hold no row for the filter, so keep reading until one
    // does, up to a few chunks per click.
    async function handleLoadMore() {
        // Paging during a refresh would read past the refreshed first page.
        if (history.isFetching) return
        setLoadingMore(true)
        try {
            await loadMore({
                // Don't cancel a refresh that starts meanwhile.
                fetchNextPage: () =>
                    history.fetchNextPage({ cancelRefetch: false }),
                hasVisibleRow: (page) =>
                    filterTransactionHistoryEntries(
                        createTransactionHistoryEntries(page.transactions),
                        partyId,
                        filter
                    ).length > 0,
                pageCount: history.data?.pages.length ?? 0,
            })
        } finally {
            setLoadingMore(false)
        }
    }

    const hasNextPage = history.hasNextPage

    return (
        <>
            <Stack direction="row" sx={{ alignItems: 'center' }}>
                <Tabs
                    value={filter}
                    onChange={(_, value: TransactionFilter) => setFilter(value)}
                    aria-label="Transaction history filter"
                    sx={{
                        flex: 1,
                        minWidth: 0,
                        '& .MuiTab-root': { minWidth: 0, px: 1.5 },
                    }}
                >
                    {FILTERS.map((value) => (
                        <Tab
                            key={value}
                            value={value}
                            label={FILTER_LABEL_BY_FILTER[value]}
                        />
                    ))}
                </Tabs>
                <Tooltip title="Refresh">
                    <span>
                        <IconButton
                            aria-label="Refresh"
                            disabled={history.isFetching}
                            onClick={() =>
                                void refreshTransactionHistory(queryClient)
                            }
                        >
                            <Refresh />
                        </IconButton>
                    </span>
                </Tooltip>
            </Stack>

            {history.clientError ? (
                <Alert severity="error">
                    Couldn't load the transaction history.{' '}
                    {history.clientError.message}
                </Alert>
            ) : (
                history.isError && (
                    <Alert
                        severity="error"
                        action={
                            <Button
                                color="inherit"
                                size="small"
                                disabled={history.isFetching}
                                onClick={() =>
                                    void (history.isFetchNextPageError
                                        ? handleLoadMore()
                                        : history.refetch())
                                }
                            >
                                Retry
                            </Button>
                        }
                    >
                        Couldn't load the transaction history.{' '}
                        {history.error?.message}
                    </Alert>
                )
            )}

            {!history.data ? (
                !history.isError && <PageLoader />
            ) : rows.length === 0 ? (
                <Alert severity="info">
                    {getEmptyMessage({
                        filter,
                        hasMoreHistory: hasNextPage,
                        totalLoadedTransactions: entries.length,
                    })}
                </Alert>
            ) : (
                <List disablePadding aria-label="Transactions">
                    {rows.map((entry, index) => {
                        const key = entryKey(entry)
                        return (
                            <Fragment key={key}>
                                {index > 0 && <Divider component="li" />}
                                <HistoryRow
                                    display={getTransactionDisplay(
                                        entry,
                                        partyId
                                    )}
                                    expanded={expanded === key}
                                    onToggle={() =>
                                        setExpanded(
                                            expanded === key ? undefined : key
                                        )
                                    }
                                />
                            </Fragment>
                        )
                    })}
                </List>
            )}

            {history.data &&
                (hasNextPage ? (
                    <Button
                        variant="outlined"
                        disabled={loadingMore || history.isFetching}
                        onClick={() => void handleLoadMore()}
                    >
                        {loadingMore ? 'Loading…' : 'Load more'}
                    </Button>
                ) : (
                    rows.length > 0 && (
                        <Typography
                            variant="body2"
                            color="text.secondary"
                            sx={{ textAlign: 'center' }}
                        >
                            No more transactions to load
                        </Typography>
                    )
                ))}
        </>
    )
}

function HistoryRow({
    display,
    expanded,
    onToggle,
}: {
    display: TransactionDisplay
    expanded: boolean
    onToggle: () => void
}) {
    const amount = formatDisplayAmount(display)

    return (
        <ListItem disablePadding sx={{ display: 'block' }}>
            <ListItemButton
                onClick={onToggle}
                aria-expanded={expanded}
                sx={{ px: 1, gap: 1 }}
            >
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Stack direction="row" sx={{ gap: 1 }}>
                        <Typography
                            variant="body2"
                            sx={{ flex: 1, minWidth: 0, fontWeight: 500 }}
                        >
                            {display.type}
                        </Typography>
                        <Typography
                            variant="body2"
                            sx={{
                                color: AMOUNT_COLOR[display.balanceEffect],
                                fontWeight: 600,
                                textAlign: 'right',
                                overflowWrap: 'anywhere',
                            }}
                        >
                            {amount === null ? (
                                '—'
                            ) : (
                                <>
                                    {amount} <AssetSymbol display={display} />
                                </>
                            )}
                        </Typography>
                    </Stack>
                    <Typography variant="caption" color="text.secondary">
                        {new Date(display.date).toLocaleString()}
                    </Typography>
                </Box>
                {expanded ? (
                    <ExpandLess fontSize="small" />
                ) : (
                    <ExpandMore fontSize="small" />
                )}
            </ListItemButton>
            <Collapse in={expanded} unmountOnExit>
                <Stack sx={{ px: 1, pb: 1 }}>
                    <Detail label="Counterparty">
                        <Counterparty counterparty={display.counterparty} />
                    </Detail>
                    <Detail label="Update ID">
                        <CopyableId
                            value={display.updateId}
                            maxLength={12}
                            label="Copy update ID"
                        />
                    </Detail>
                </Stack>
            </Collapse>
        </ListItem>
    )
}

function AssetSymbol({ display }: { display: TransactionDisplay }) {
    return display.instrumentId ? (
        <InstrumentSymbol instrumentId={display.instrumentId} />
    ) : (
        display.asset
    )
}

function InstrumentSymbol({
    instrumentId,
}: {
    instrumentId: { admin: string; id: string }
}) {
    return useSymbol({ instrumentId })
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
    return (
        <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
            <Typography
                variant="caption"
                color="text.secondary"
                sx={{ width: 88, flexShrink: 0 }}
            >
                {label}
            </Typography>
            {children}
        </Stack>
    )
}

function Counterparty({ counterparty }: { counterparty: string | null }) {
    if (counterparty === null || counterparty === 'Self') {
        return <Typography variant="body2">{counterparty ?? 'N/A'}</Typography>
    }
    return (
        <CopyableId
            value={counterparty}
            maxLength={8}
            label="Copy counterparty"
        />
    )
}

function CopyableId({
    value,
    maxLength,
    label,
}: {
    value: string
    maxLength: number
    label: string
}) {
    return (
        <Stack
            direction="row"
            sx={{ alignItems: 'center', minWidth: 0, flex: 1 }}
        >
            <Typography
                variant="body2"
                title={value}
                sx={{ minWidth: 0, overflowWrap: 'anywhere' }}
            >
                {shortenId(value, maxLength)}
            </Typography>
            <CopyButton value={value} label={label} />
        </Stack>
    )
}
