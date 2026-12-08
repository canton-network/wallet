// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { AbstractLedgerProvider } from '@canton-network/core-provider-ledger'
import type { Transaction } from '@canton-network/core-tx-parser'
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
    })

    it('stops at the ledger start, without reading updates when there is nothing to read', async () => {
        const pruned = fakeLedger({
            offsets: [],
            ledgerEnd: 1000,
            prunedUpTo: 100,
        })
        const page = await fetchTransactionHistoryPage({
            provider: pruned,
            partyId,
        })
        expect(page.beginExclusive).toBe(100)
        expect(page.beginIsLedgerStart).toBe(true)

        // An empty ledger, and a cursor below the pruned offset: the ledger
        // rejects a range that isn't positive.
        const empty = fakeLedger({ offsets: [], ledgerEnd: 0 })
        const belowPruned = fakeLedger({
            offsets: [50, 300],
            ledgerEnd: 300,
            prunedUpTo: 100,
        })
        for (const [provider, endInclusive] of [
            [empty, undefined],
            [belowPruned, 80],
        ] as const) {
            const startPage = await fetchTransactionHistoryPage({
                provider,
                partyId,
                ...(endInclusive === undefined ? {} : { endInclusive }),
            })
            expect(startPage.transactions).toEqual([])
            expect(startPage.beginIsLedgerStart).toBe(true)
            expect(updateRequests(provider)).toEqual([])
        }
    })

    it('leaves out a transaction the parser cannot parse, but rejects when a ledger request the parser makes fails', async () => {
        const unparseable = fakeLedger({ offsets: [1, 2, 3], ledgerEnd: 3 })
        parse.mockImplementation(async (_provider, tx) => {
            if (tx.offset === 2) throw new Error('unexpected event')
            return parsed(tx)
        })
        const page = await fetchTransactionHistoryPage({
            provider: unparseable,
            partyId,
        })
        expect(offsetsOf(page.transactions)).toEqual([3, 1])

        const error = { code: 'UNAVAILABLE', cause: 'ledger down' }
        const failing = fakeLedger({ offsets: [1, 2], ledgerEnd: 2 })
        parse.mockImplementation(async (parserProvider, tx) => {
            if (tx.offset === 2) {
                failing.request.mockRejectedValueOnce(error)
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
            fetchTransactionHistoryPage({ provider: failing, partyId })
        ).rejects.toBe(error)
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
})
