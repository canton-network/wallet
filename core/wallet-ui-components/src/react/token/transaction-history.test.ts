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
