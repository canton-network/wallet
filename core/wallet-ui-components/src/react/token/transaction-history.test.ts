// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type {
    Holding,
    Label,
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

const summary = (amountChange: string) => ({
    instrumentId: amulet,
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

const transferIn = (sender: string, amount: string) =>
    event({
        label: { ...knownLabel, type: 'TransferIn', sender },
        unlockedHoldingsChangeSummaries: [summary(amount)],
    })

const transferOut = (receiver: string, amount: string) =>
    event({
        label: {
            ...knownLabel,
            type: 'TransferOut',
            receiverAmounts: [{ receiver, amount }],
        },
        unlockedHoldingsChangeSummaries: [summary(`-${amount}`)],
    })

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
    it('shows a direct transfer in as received from the sender', () => {
        expect(display(transferIn(bob, '10'), alice)).toMatchObject({
            type: 'Transfer received ↘',
            direction: 'received',
            signedAmount: '+10',
            counterparty: bob,
        })
    })

    it('shows a direct transfer out as sent to the receiver', () => {
        expect(display(transferOut(bob, '4'), alice)).toMatchObject({
            type: 'Transfer sent ↗',
            direction: 'sent',
            signedAmount: '-4',
            counterparty: bob,
        })
    })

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

    it('shows a completed offer as a transfer that moves the balance', () => {
        expect(display(offer('Completed'), alice)).toMatchObject({
            type: 'Transfer sent ↗',
            balanceEffect: 'debit',
            signedAmount: '-2',
        })
        expect(display(offer('Completed'), bob)).toMatchObject({
            type: 'Transfer received ↘',
            balanceEffect: 'credit',
            signedAmount: '+2',
        })
    })

    it('shows a reserved allocation with the other side of its leg', () => {
        const allocate = event({
            label: {
                ...knownLabel,
                type: 'Lock',
                tokenStandardChoice: {
                    name: 'AllocationFactory_Allocate',
                    choiceArgument: {
                        allocation: {
                            transferLeg: {
                                sender: alice,
                                receiver: bob,
                                amount: '5',
                                instrumentId: amulet,
                            },
                        },
                    },
                    exerciseResult: null,
                },
            } as Label,
        })

        expect(display(allocate, alice)).toMatchObject({
            type: 'Allocation reserved',
            direction: 'unknown',
            amount: '5',
            counterparty: bob,
        })
    })

    it('gives the instrument from the transfer view or the holding summary, or null', () => {
        expect(display(offer('Pending'), alice).instrumentId).toEqual(amulet)
        expect(display(transferIn(bob, '1'), alice).instrumentId).toEqual(
            amulet
        )
        expect(display(event({}), alice)).toMatchObject({
            instrumentId: null,
            asset: '—',
        })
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

    it('keeps a standalone unlock', () => {
        const entries = createTransactionHistoryEntries([transaction(unlock)])

        expect(entries.map(({ event }) => event)).toEqual([unlock])
    })
})

describe('filterTransactionHistoryEntries', () => {
    const received = transferIn(bob, '1')
    const sent = transferOut(bob, '1')
    const entries = createTransactionHistoryEntries([
        transaction(received, sent),
    ])
    const shown = (filter: 'received' | 'sent') =>
        filterTransactionHistoryEntries(entries, alice, filter).map(
            ({ event }) => event
        )

    it('keeps only received rows for Received', () => {
        expect(shown('received')).toEqual([received])
    })

    it('keeps only sent rows for Sent', () => {
        expect(shown('sent')).toEqual([sent])
    })
})
