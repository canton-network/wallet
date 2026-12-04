// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { AbstractLedgerProvider } from '@canton-network/core-provider-ledger'
import {
    TokenStandardTransactionInterfaces,
    type Transaction,
} from '@canton-network/core-tx-parser'
import type { PartyId } from '@canton-network/core-types'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fetchTransactionHistoryPage } from './transaction-history.ts'

/* oxlint-disable typescript/no-explicit-any */
type JsTransaction = { offset: number; updateId: string }

const { parse } = vi.hoisted(() => ({
    parse: vi.fn<
        (
            provider: AbstractLedgerProvider,
            tx: JsTransaction
        ) => Promise<Transaction>
    >(),
}))

vi.mock('@canton-network/core-tx-parser', async (importActual) => {
    const actual =
        await importActual<typeof import('@canton-network/core-tx-parser')>()
    return {
        ...actual,
        TransactionParser: vi.fn(function (
            provider: AbstractLedgerProvider,
            tx: JsTransaction
        ) {
            return { parseTransaction: () => parse(provider, tx) }
        }),
    }
})

const partyId = 'alice::1220' as PartyId

const parsed = (tx: JsTransaction): Transaction => ({
    updateId: tx.updateId,
    offset: tx.offset,
    recordTime: '2026-12-03T00:00:00Z',
    synchronizerId: 'sync',
    events: [{} as Transaction['events'][number]],
})

/** A ledger holding one transaction at each offset and an offset checkpoint
 *  at each of `checkpoints`. `/v2/updates` returns the updates in
 *  `(beginExclusive, endInclusive]`, up to `query.limit`. */
function fakeLedger({
    offsets,
    checkpoints = [],
    ledgerEnd,
    prunedUpTo = 0,
}: {
    offsets: number[]
    checkpoints?: number[]
    ledgerEnd: number
    prunedUpTo?: number
}) {
    const request = vi.fn(async ({ params }: { params: any }) => {
        switch (params.resource) {
            case '/v2/state/ledger-end':
                return { offset: ledgerEnd }
            case '/v2/state/latest-pruned-offsets':
                return { participantPrunedUpToInclusive: prunedUpTo }
            case '/v2/updates':
                return [
                    ...offsets.map((offset) => ({
                        offset,
                        update: {
                            Transaction: {
                                value: { offset, updateId: `update-${offset}` },
                            },
                        },
                    })),
                    ...checkpoints.map((offset) => ({
                        offset,
                        update: { OffsetCheckpoint: { value: { offset } } },
                    })),
                ]
                    .filter(
                        ({ offset }) =>
                            offset > params.body.beginExclusive &&
                            offset <= (params.body.endInclusive ?? Infinity)
                    )
                    .sort((a, b) => a.offset - b.offset)
                    .slice(0, params.query.limit)
                    .map(({ update }) => ({ update }))
            default:
                throw new Error(`unexpected request ${params.resource}`)
        }
    })
    return { request } as AbstractLedgerProvider & { request: typeof request }
}

const updateRequests = (provider: ReturnType<typeof fakeLedger>) =>
    provider.request.mock.calls
        .map(([args]) => args.params)
        .filter((params) => params.resource === '/v2/updates')

const offsetsOf = (transactions: Transaction[]) =>
    transactions.map((tx) => tx.offset)

describe('fetchTransactionHistoryPage', () => {
    beforeEach(() => {
        parse.mockReset()
        parse.mockImplementation(async (_provider, tx) => parsed(tx))
    })

    it('ends the first page at the ledger end', async () => {
        const provider = fakeLedger({ offsets: [300, 500], ledgerEnd: 500 })

        const page = await fetchTransactionHistoryPage({ provider, partyId })

        expect(page).toEqual({
            transactions: [
                parsed({ offset: 500, updateId: 'update-500' }),
                parsed({ offset: 300, updateId: 'update-300' }),
            ],
            beginExclusive: 244,
            endInclusive: 500,
            beginIsLedgerStart: false,
        })
    })

    it('reads only the range ending at endInclusive and keeps the update at that offset', async () => {
        const provider = fakeLedger({
            offsets: [10, 20, 300, 301],
            ledgerEnd: 301,
        })

        const page = await fetchTransactionHistoryPage({
            provider,
            partyId,
            endInclusive: 300,
        })

        expect(offsetsOf(page.transactions)).toEqual([300])
        expect(page.beginExclusive).toBe(44)
        expect(page.endInclusive).toBe(300)
        expect(updateRequests(provider)[0].body.beginExclusive).toBe(44)
        expect(provider.request).not.toHaveBeenCalledWith({
            method: 'ledgerApi',
            params: expect.objectContaining({
                resource: '/v2/state/ledger-end',
            }),
        })
    })

    it('doubles an empty window until it finds updates', async () => {
        const provider = fakeLedger({ offsets: [600], ledgerEnd: 1000 })

        const page = await fetchTransactionHistoryPage({ provider, partyId })

        expect(offsetsOf(page.transactions)).toEqual([600])
        expect(page.beginExclusive).toBe(488)
        expect(page.beginIsLedgerStart).toBe(false)
        expect(
            updateRequests(provider).map((params) => params.body.beginExclusive)
        ).toEqual([744, 488, 600])
    })

    it('doubles past a window that holds only an offset checkpoint', async () => {
        const provider = fakeLedger({
            offsets: [600],
            checkpoints: [900],
            ledgerEnd: 1000,
        })

        const page = await fetchTransactionHistoryPage({ provider, partyId })

        expect(offsetsOf(page.transactions)).toEqual([600])
        expect(page.beginExclusive).toBe(488)
    })

    it('stops doubling at the pruned offset and marks the ledger start', async () => {
        const provider = fakeLedger({
            offsets: [],
            ledgerEnd: 1000,
            prunedUpTo: 100,
        })

        const page = await fetchTransactionHistoryPage({ provider, partyId })

        expect(page.transactions).toEqual([])
        expect(page.beginExclusive).toBe(100)
        expect(page.beginIsLedgerStart).toBe(true)
        expect(
            updateRequests(provider).map((params) => params.body.beginExclusive)
        ).toEqual([744, 488, 100])
    })

    it('returns an empty page at the ledger start for an empty ledger', async () => {
        const provider = fakeLedger({ offsets: [], ledgerEnd: 0 })

        const page = await fetchTransactionHistoryPage({ provider, partyId })

        expect(page).toEqual({
            transactions: [],
            beginExclusive: 0,
            endInclusive: 0,
            beginIsLedgerStart: true,
        })
        expect(updateRequests(provider)).toEqual([])
    })

    it('returns an empty page at the ledger start for a cursor below the pruned offset', async () => {
        const provider = fakeLedger({
            offsets: [50, 300],
            ledgerEnd: 300,
            prunedUpTo: 100,
        })

        const page = await fetchTransactionHistoryPage({
            provider,
            partyId,
            endInclusive: 80,
        })

        expect(page).toEqual({
            transactions: [],
            beginExclusive: 80,
            endInclusive: 80,
            beginIsLedgerStart: true,
        })
        expect(updateRequests(provider)).toEqual([])
    })

    it('treats a missing ledger end and pruned offset as 0', async () => {
        const provider = fakeLedger({ offsets: [], ledgerEnd: 0 })
        provider.request.mockImplementation(async ({ params }) => {
            if (params.resource === '/v2/updates') {
                throw new Error('unexpected request')
            }
            return {} as any
        })

        const page = await fetchTransactionHistoryPage({ provider, partyId })

        expect(page).toEqual({
            transactions: [],
            beginExclusive: 0,
            endInclusive: 0,
            beginIsLedgerStart: true,
        })
    })

    it('reads a range of more than 32 updates across several requests', async () => {
        const offsets = Array.from({ length: 40 }, (_, i) => i + 1)
        const provider = fakeLedger({ offsets, ledgerEnd: 40 })

        const page = await fetchTransactionHistoryPage({ provider, partyId })

        expect(offsetsOf(page.transactions)).toEqual(offsets.toReversed())
        expect(
            updateRequests(provider).map((params) => params.body.beginExclusive)
        ).toEqual([0, 32])
    })

    it('leaves out transactions without events', async () => {
        const provider = fakeLedger({ offsets: [1, 2], ledgerEnd: 2 })
        parse.mockImplementation(async (_provider, tx) => ({
            ...parsed(tx),
            events: tx.offset === 1 ? [] : parsed(tx).events,
        }))

        const page = await fetchTransactionHistoryPage({ provider, partyId })

        expect(offsetsOf(page.transactions)).toEqual([2])
    })

    it('leaves out a transaction the parser cannot parse', async () => {
        const provider = fakeLedger({ offsets: [1, 2, 3], ledgerEnd: 3 })
        parse.mockImplementation(async (_provider, tx) => {
            if (tx.offset === 2) throw new Error('unexpected event')
            return parsed(tx)
        })

        const page = await fetchTransactionHistoryPage({ provider, partyId })

        expect(offsetsOf(page.transactions)).toEqual([3, 1])
    })

    it('rejects when a ledger request fails', async () => {
        const error = { code: 'UNAVAILABLE', cause: 'ledger down' }
        const provider = fakeLedger({ offsets: [1], ledgerEnd: 1 })
        provider.request.mockRejectedValue(error)

        await expect(
            fetchTransactionHistoryPage({ provider, partyId })
        ).rejects.toBe(error)
    })

    it('rejects when a ledger request the parser makes fails', async () => {
        const error = { code: 'UNAVAILABLE', cause: 'ledger down' }
        const provider = fakeLedger({ offsets: [1, 2], ledgerEnd: 2 })
        parse.mockImplementation(async (parserProvider, tx) => {
            if (tx.offset === 2) {
                provider.request.mockRejectedValueOnce(error)
                await parserProvider.request({
                    method: 'ledgerApi',
                    params: {
                        resource: '/v2/events/events-by-contract-id',
                        requestMethod: 'post',
                        body: { contractId: 'cid' },
                    },
                } as any)
            }
            return parsed(tx)
        })

        await expect(
            fetchTransactionHistoryPage({ provider, partyId })
        ).rejects.toBe(error)
    })

    it('does not reject when the parser finds no events for a contract', async () => {
        const provider = fakeLedger({ offsets: [1, 2], ledgerEnd: 2 })
        parse.mockImplementation(async (parserProvider, tx) => {
            if (tx.offset === 2) {
                provider.request.mockRejectedValueOnce({
                    code: 'CONTRACT_EVENTS_NOT_FOUND',
                })
                await parserProvider.request({
                    method: 'ledgerApi',
                    params: {
                        resource: '/v2/events/events-by-contract-id',
                        requestMethod: 'post',
                        body: { contractId: 'cid' },
                    },
                } as any)
            }
            return parsed(tx)
        })

        const page = await fetchTransactionHistoryPage({ provider, partyId })

        expect(offsetsOf(page.transactions)).toEqual([1])
    })

    it('skips only the transaction whose contract is missing through the extension dApp provider', async () => {
        const provider = fakeLedger({ offsets: [1, 2, 3], ledgerEnd: 3 })
        // The dApp provider's serialized JSON-RPC error, with the ledger's
        // error under `data.cause`.
        const missingContract = {
            code: -32603,
            message: 'Internal JSON-RPC error.',
            data: { cause: { code: 'CONTRACT_EVENTS_NOT_FOUND' } },
        }
        parse.mockImplementation(async (parserProvider, tx) => {
            if (tx.offset === 2) {
                provider.request.mockRejectedValueOnce(missingContract)
                await parserProvider.request({
                    method: 'ledgerApi',
                    params: {
                        resource: '/v2/events/events-by-contract-id',
                        requestMethod: 'post',
                        body: { contractId: 'cid' },
                    },
                } as any)
            }
            return parsed(tx)
        })

        const page = await fetchTransactionHistoryPage({ provider, partyId })

        expect(offsetsOf(page.transactions)).toEqual([3, 1])
    })

    it('requests ledger effects for the token standard interfaces and all other events', async () => {
        const provider = fakeLedger({ offsets: [1], ledgerEnd: 1 })

        await fetchTransactionHistoryPage({ provider, partyId })

        expect(updateRequests(provider)[0]).toEqual({
            resource: '/v2/updates',
            requestMethod: 'post',
            body: {
                beginExclusive: 0,
                endInclusive: 1,
                updateFormat: {
                    includeTransactions: {
                        transactionShape: 'TRANSACTION_SHAPE_LEDGER_EFFECTS',
                        eventFormat: {
                            verbose: false,
                            filtersByParty: {
                                [partyId]: {
                                    cumulative: [
                                        ...TokenStandardTransactionInterfaces.map(
                                            (interfaceId) => ({
                                                identifierFilter: {
                                                    InterfaceFilter: {
                                                        value: {
                                                            interfaceId,
                                                            includeInterfaceView: true,
                                                            includeCreatedEventBlob: true,
                                                        },
                                                    },
                                                },
                                            })
                                        ),
                                        {
                                            identifierFilter: {
                                                WildcardFilter: {
                                                    value: {
                                                        includeCreatedEventBlob: true,
                                                    },
                                                },
                                            },
                                        },
                                    ],
                                },
                            },
                        },
                    },
                },
            },
            query: { limit: 32 },
        })
    })
})
