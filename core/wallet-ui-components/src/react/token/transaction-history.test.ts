// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type {
    Holding,
    TokenStandardEvent,
    Transaction,
    TransferInstructionCurrentTag,
} from '@canton-network/core-tx-parser'
import { describe, expect, it } from 'vitest'

import { alice, amulet, bob } from './__tests__/fixtures.ts'
import {
    createTransactionHistoryEntries,
    filterTransactionHistoryEntries,
    formatDisplayAmount,
    getTransactionDisplay,
} from './transaction-history.ts'

const knownLabel = {
    meta: undefined,
    mintAmount: '0',
    burnAmount: '0',
    reason: null,
    tokenStandardChoice: null,
}

const noChange = { creates: [], archives: [] }

const change = (amountChange: string, instrumentId = amulet) => ({
    instrumentId,
    numInputs: 0,
    inputAmount: '0',
    numOutputs: 0,
    outputAmount: '0',
    amountChange,
})

const heldBy = (contractId: string) => ({ contractId }) as Holding

// Leaves out the deprecated single-summary fields, which the display code
// doesn't read.
function event(fields: Partial<TokenStandardEvent>): TokenStandardEvent {
    return {
        label: { ...knownLabel, type: 'MergeSplit' },
        lockedHoldingsChange: noChange,
        lockedHoldingsChangeSummaries: [],
        unlockedHoldingsChange: noChange,
        unlockedHoldingsChangeSummaries: [],
        transferInstruction: null,
        ...fields,
    } as TokenStandardEvent
}

function transaction(...events: TokenStandardEvent[]): Transaction {
    return {
        updateId: 'update-1',
        offset: 1,
        recordTime: '2026-01-01T00:00:00.000Z',
        synchronizerId: 'sync::1220',
        events,
    }
}

const offer = (tag: TransferInstructionCurrentTag) =>
    event({
        label: { ...knownLabel, type: 'TransferOut', receiverAmounts: [] },
        transferInstruction: {
            originalInstructionCid: null,
            transfer: {
                sender: alice,
                receiver: bob,
                amount: '2',
                instrumentId: amulet,
            },
            status: { before: null, current: { tag, value: {} } },
            meta: null,
        },
    })

const display = (e: TokenStandardEvent, partyId: string) => {
    const [entry] = createTransactionHistoryEntries([transaction(e)])
    const shown = getTransactionDisplay(entry, partyId)
    return { ...shown, signedAmount: formatDisplayAmount(shown) }
}

describe('getTransactionDisplay', () => {
    it('shows a direct send as a debit even when the parser attaches a placeholder pending status', () => {
        const sent = event({
            label: {
                ...knownLabel,
                type: 'TransferOut',
                receiverAmounts: [
                    { receiver: alice, amount: '0.1' },
                    { receiver: bob, amount: '0.2' },
                ],
            },
            transferInstruction: {
                originalInstructionCid: null,
                status: {
                    before: null,
                    current: { tag: 'Pending', value: {} },
                },
                meta: null,
            },
            unlockedHoldingsChangeSummaries: [change('-0.2')],
        })

        expect(display(sent, alice)).toMatchObject({
            type: 'Transfer sent ↗',
            direction: 'sent',
            balanceEffect: 'debit',
            signedAmount: '-0.3',
            counterparty: bob,
        })
    })

    it('shows the owners of a completed v2 transfer between accounts', () => {
        const completed = event({
            transferInstruction: {
                originalInstructionCid: null,
                transfer: {
                    sender: { owner: alice, id: 'trading', provider: null },
                    receiver: { owner: bob, id: 'trading', provider: null },
                    amount: '2',
                    instrumentId: amulet,
                },
                status: {
                    before: null,
                    current: { tag: 'Completed', value: {} },
                },
                meta: null,
            },
        })

        expect(display(completed, alice)).toMatchObject({
            balanceEffect: 'debit',
            signedAmount: '-2',
            counterparty: bob,
        })
        expect(display(completed, bob)).toMatchObject({
            type: 'Transfer received ↘',
            balanceEffect: 'credit',
            signedAmount: '+2',
            counterparty: alice,
        })
    })

    it.each([
        { unlocked: '5', balanceEffect: 'credit', signedAmount: '+2' },
        { unlocked: '3', balanceEffect: 'none', signedAmount: '0' },
        { unlocked: '1', balanceEffect: 'debit', signedAmount: '-2' },
    ])(
        'shows a settlement as $balanceEffect after netting the same instrument',
        ({ unlocked, balanceEffect, signedAmount }) => {
            const settled = event({
                label: {
                    ...knownLabel,
                    type: 'Settlement',
                    netTransfers: [],
                },
                unlockedHoldingsChangeSummaries: [change(unlocked)],
                lockedHoldingsChangeSummaries: [
                    change('-3'),
                    // The same instrument name at a different registry is a different asset.
                    change('12', { ...amulet, admin: bob }),
                ],
            })

            expect(display(settled, alice)).toMatchObject({
                type: 'Trade settled',
                direction: 'unknown',
                instrumentId: amulet,
                balanceEffect,
                signedAmount,
            })
        }
    )

    it('shows a pending offer as sent by the sender and received by the receiver, without a balance change', () => {
        expect(display(offer('Pending'), alice)).toMatchObject({
            type: 'Offer sent ↗',
            direction: 'sent',
            balanceEffect: 'none',
            counterparty: bob,
        })
        expect(display(offer('Pending'), bob)).toMatchObject({
            type: 'Offer received ↘',
            direction: 'received',
            balanceEffect: 'none',
            counterparty: alice,
        })
    })
})

it('filters history by direction without treating a settlement credit as a received transfer', () => {
    const received = event({
        label: { ...knownLabel, type: 'TransferIn', sender: bob },
        unlockedHoldingsChangeSummaries: [change('1')],
    })
    const sent = offer('Pending')
    const settlement = event({
        label: { ...knownLabel, type: 'Settlement', netTransfers: [] },
        unlockedHoldingsChangeSummaries: [change('2')],
    })
    const entries = createTransactionHistoryEntries([
        transaction(received, sent, settlement),
    ])

    expect(filterTransactionHistoryEntries(entries, alice, 'all')).toEqual(
        entries
    )
    expect(filterTransactionHistoryEntries(entries, alice, 'received')).toEqual(
        [entries[0]]
    )
    expect(filterTransactionHistoryEntries(entries, alice, 'sent')).toEqual([
        entries[1],
    ])
    expect(display(received, alice)).toMatchObject({
        signedAmount: '+1',
        counterparty: bob,
    })
})

describe('createTransactionHistoryEntries', () => {
    const unlock = event({
        label: { ...knownLabel, type: 'Unlock' },
        unlockedHoldingsChange: { creates: [heldBy('released')], archives: [] },
    })

    it('hides an unlock whose released holding another event of the transaction archives', () => {
        const spend = event({
            label: {
                ...knownLabel,
                type: 'TransferOut',
                receiverAmounts: [{ receiver: bob, amount: '1' }],
            },
            unlockedHoldingsChange: {
                creates: [],
                archives: [heldBy('released')],
            },
        })

        const entries = createTransactionHistoryEntries([
            transaction(unlock, spend),
        ])

        expect(entries.map(({ event }) => event)).toEqual([spend])
    })
})
