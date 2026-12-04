// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    EventFilterBySetup,
    type LedgerCommonSchemas,
} from '@canton-network/core-ledger-client-types'
import type {
    AbstractLedgerProvider,
    Ops,
} from '@canton-network/core-provider-ledger'
import {
    TokenStandardTransactionInterfaces,
    TransactionParser,
    isContractEventsNotFoundError,
    type Transaction,
} from '@canton-network/core-tx-parser'
import type { PartyId } from '@canton-network/core-types'
import { getLogger } from '@logtape/logtape'

/** Offsets a page covers before it doubles the window for an empty range. */
const HISTORY_WINDOW = 256

/** Updates read per `/v2/updates` request. */
const UPDATES_PER_REQUEST = 32

const logger = getLogger([
    'core',
    'token-standard-service',
    'transaction-history',
])

type Update = Ops.PostV2Updates['ledgerApi']['result'][number]
type JsTransaction = LedgerCommonSchemas['JsTransaction']
type EventFormat = LedgerCommonSchemas['EventFormat']

export type TransactionHistoryPage = {
    /** The party's token standard transactions in the range, newest first. */
    transactions: Transaction[]
    beginExclusive: number
    endInclusive: number
    /** No older page exists. */
    beginIsLedgerStart: boolean
}

/**
 * Reads one page of a party's token standard transactions, ending at
 * `endInclusive` (the ledger end when absent). Pass the previous page's
 * `beginExclusive` as `endInclusive` to read the next older page.
 *
 * A transaction the parser cannot parse is left out. A failed ledger request,
 * including one the parser makes, rejects the page.
 */
export async function fetchTransactionHistoryPage({
    provider,
    partyId,
    endInclusive,
}: {
    provider: AbstractLedgerProvider
    partyId: PartyId
    endInclusive?: number
}): Promise<TransactionHistoryPage> {
    const end = endInclusive ?? (await getLedgerEnd(provider))
    const ledgerStart = await getLedgerStart(provider)
    // An empty ledger, or a cursor at or below a pruned start, has nothing
    // to read, and the ledger rejects an `endInclusive` that isn't positive.
    if (end <= ledgerStart) {
        return {
            transactions: [],
            beginExclusive: end,
            endInclusive: end,
            beginIsLedgerStart: true,
        }
    }
    const eventFormat = EventFilterBySetup({
        interfaceIds: TokenStandardTransactionInterfaces,
        partyId,
        isMasterUser: false,
        includeWildcard: true,
    })

    // Widen the window until it holds a transaction or reaches the ledger
    // start. Offset checkpoints don't count: a quiet party on a busy ledger
    // would otherwise stop at a window with nothing to show.
    let window = HISTORY_WINDOW
    let beginExclusive = Math.max(ledgerStart, end - window)
    let range = await readRange({
        provider,
        partyId,
        eventFormat,
        beginExclusive,
        endInclusive: end,
    })
    while (range.transactionCount === 0 && beginExclusive > ledgerStart) {
        window *= 2
        beginExclusive = Math.max(ledgerStart, end - window)
        range = await readRange({
            provider,
            partyId,
            eventFormat,
            beginExclusive,
            endInclusive: end,
        })
    }

    return {
        transactions: range.transactions.sort((a, b) => b.offset - a.offset),
        beginExclusive,
        endInclusive: end,
        beginIsLedgerStart: beginExclusive <= ledgerStart,
    }
}

async function getLedgerEnd(provider: AbstractLedgerProvider): Promise<number> {
    const ledgerEnd = await provider.request<Ops.GetV2StateLedgerEnd>({
        method: 'ledgerApi',
        params: {
            resource: '/v2/state/ledger-end',
            requestMethod: 'get',
        },
    })
    return ledgerEnd.offset ?? 0
}

async function getLedgerStart(
    provider: AbstractLedgerProvider
): Promise<number> {
    const pruned = await provider.request<Ops.GetV2StateLatestPrunedOffsets>({
        method: 'ledgerApi',
        params: {
            resource: '/v2/state/latest-pruned-offsets',
            requestMethod: 'get',
        },
    })
    return pruned.participantPrunedUpToInclusive ?? 0
}

/** Reads and parses the updates in `(beginExclusive, endInclusive]`. */
async function readRange({
    provider,
    partyId,
    eventFormat,
    beginExclusive,
    endInclusive,
}: {
    provider: AbstractLedgerProvider
    partyId: PartyId
    eventFormat: EventFormat
    beginExclusive: number
    endInclusive: number
}): Promise<{ transactionCount: number; transactions: Transaction[] }> {
    let transactionCount = 0
    const transactions: Transaction[] = []
    for await (const updates of paginateUpdates({
        provider,
        eventFormat,
        beginExclusive,
        endInclusive,
    })) {
        const jsTransactions = updates.flatMap((update) =>
            update.update && 'Transaction' in update.update
                ? [update.update.Transaction.value]
                : []
        )
        transactionCount += jsTransactions.length
        const parsed = await parseTransactions(
            provider,
            partyId,
            jsTransactions
        )
        transactions.push(...parsed.filter((tx) => tx.events.length > 0))
    }
    return { transactionCount, transactions }
}

/** Yields the updates in `(beginExclusive, endInclusive]`, one request at a
 *  time. */
async function* paginateUpdates({
    provider,
    eventFormat,
    beginExclusive,
    endInclusive,
}: {
    provider: AbstractLedgerProvider
    eventFormat: EventFormat
    beginExclusive: number
    endInclusive: number
}): AsyncGenerator<Update[], void, void> {
    let more = true
    while (more) {
        const updates = await provider.request<Ops.PostV2Updates>({
            method: 'ledgerApi',
            params: {
                resource: '/v2/updates',
                requestMethod: 'post',
                body: {
                    beginExclusive,
                    endInclusive,
                    updateFormat: {
                        includeTransactions: {
                            // Tap transfers have tx-kind metadata on
                            // exercised events, which ACS_DELTA omits.
                            transactionShape:
                                'TRANSACTION_SHAPE_LEDGER_EFFECTS',
                            eventFormat,
                        },
                    },
                },
                query: {
                    limit: UPDATES_PER_REQUEST,
                },
            },
        })

        if (updates.length === 0) return

        // Filter out updates after endInclusive. If we received any at or
        // after endInclusive, we immediately know that we won't have more
        // pages. Note that the update at exactly endInclusive is still part
        // of the requested range and must be kept, otherwise the most recent
        // transaction (at the ledger end) would be silently lost.
        const relevantUpdates: Update[] = []
        for (const update of updates) {
            const offset = updateOffset(update)
            if (offset >= endInclusive) more = false
            if (offset <= endInclusive) relevantUpdates.push(update)
            beginExclusive = Math.max(beginExclusive, offset)
        }
        yield relevantUpdates
    }
}

function updateOffset(update: Update): number {
    const kind = update.update
    if (!kind) throw new Error('Ledger update kind is missing')
    if ('OffsetCheckpoint' in kind) return kind.OffsetCheckpoint.value.offset
    if ('Reassignment' in kind) return kind.Reassignment.value.offset
    if ('TopologyTransaction' in kind)
        return kind.TopologyTransaction.value.offset
    if ('Transaction' in kind) return kind.Transaction.value.offset
    throw new Error('Ledger update is missing an offset')
}

/**
 * Whether the ledger found no events for a contract. Through the extension's
 * dApp provider, the ledger's error arrives as a JSON-RPC error with the
 * original under `data.cause`.
 */
function isMissingContractError(error: unknown): boolean {
    return (
        isContractEventsNotFoundError(error) ||
        isContractEventsNotFoundError(
            (error as { data?: { cause?: unknown } } | null)?.data?.cause
        )
    )
}

/**
 * Parses the transactions, leaving out the ones the parser cannot parse.
 * Rejects with the first failed ledger request the parser made.
 */
async function parseTransactions(
    provider: AbstractLedgerProvider,
    partyId: PartyId,
    jsTransactions: JsTransaction[]
): Promise<Transaction[]> {
    const ledgerErrors: unknown[] = []
    const recordingProvider: AbstractLedgerProvider = {
        request: async (
            args: Parameters<AbstractLedgerProvider['request']>[0]
        ) => {
            try {
                return await provider.request(args)
            } catch (error) {
                // The parser treats a missing contract as having no events.
                if (!isMissingContractError(error)) {
                    ledgerErrors.push(error)
                }
                throw error
            }
        },
    }

    const results = await Promise.all(
        jsTransactions.map(async (jsTransaction) => {
            const parser = new TransactionParser(
                recordingProvider,
                jsTransaction,
                partyId,
                false // isMasterUser
            )
            try {
                return await parser.parseTransaction()
            } catch (error) {
                return { error, jsTransaction }
            }
        })
    )

    if (ledgerErrors.length > 0) throw ledgerErrors[0]

    const transactions: Transaction[] = []
    for (const result of results) {
        if ('error' in result) {
            if (!isMissingContractError(result.error)) {
                logger.warn('Failed to parse transaction {updateId}.', {
                    updateId: result.jsTransaction.updateId,
                    error: result.error,
                })
            }
        } else {
            transactions.push(result)
        }
    }
    return transactions
}
