// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    tokenQueryKeys,
    useExerciseTransfer,
    type PendingTransfer,
    type TransferInstructionChoice,
} from '@canton-network/core-wallet-ui-components/react/token'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { isNotSubmitted } from '@/shared/transfer-errors.ts'
import { ChoiceDialog } from '@/ui/components/ChoiceDialog.tsx'

import { partyLabel } from './party-label.ts'
import { hasExpired, useHasExpired } from './useHasExpired.ts'
import { useSymbol } from './useSymbol.ts'

const TEXTS: Record<
    TransferInstructionChoice,
    {
        title: string
        /** What the choice is called after "The". */
        noun: string
        outcome: (amount: string, transfer: PendingTransfer) => string
    }
> = {
    Accept: {
        title: 'Accept this transfer?',
        noun: 'acceptance',
        outcome: (amount, { sender }) =>
            `${amount} from ${partyLabel(sender)} goes to your party.`,
    },
    Reject: {
        title: 'Reject this transfer?',
        noun: 'rejection',
        outcome: (amount, { sender }) =>
            `${amount} goes back to ${partyLabel(sender)}.`,
    },
    Withdraw: {
        title: 'Withdraw this transfer?',
        noun: 'withdrawal',
        outcome: (amount, { receiver }) =>
            `${amount} to ${partyLabel(receiver)} goes back to your party.`,
    },
}

/** Confirms a choice on a pending transfer, then exercises it. */
export function TransferChoiceDialog({
    partyId,
    transfer,
    choice,
    actionable,
    onClose,
}: {
    partyId: string
    transfer: PendingTransfer
    choice: TransferInstructionChoice
    /** False while the list says the transfer can't be acted on. */
    actionable: boolean
    onClose: () => void
}) {
    const exercise = useExerciseTransfer()
    const queryClient = useQueryClient()
    const symbol = useSymbol(transfer)
    const texts = TEXTS[choice]
    // The timer can fire late, for example after the computer slept, so
    // confirming checks the deadline again.
    const [expiredOnConfirm, setExpiredOnConfirm] = useState(false)
    const expired = useHasExpired(transfer.executeBefore) || expiredOnConfirm
    // A call already sent keeps its controls until it settles.
    const acceptExpired = choice === 'Accept' && expired && !exercise.isPending
    const withheld = !actionable && !exercise.isPending

    const confirm = () => {
        if (choice === 'Accept' && hasExpired(transfer.executeBefore)) {
            setExpiredOnConfirm(true)
            return
        }
        // Not `mutate`'s callbacks: they don't run once the dialog unmounts,
        // and an unknown outcome must still refresh the lists.
        void exercise
            .mutateAsync({
                party: partyId,
                contractId: transfer.contractId,
                instrumentId: transfer.instrumentId,
                instructionChoice: choice,
                version: transfer.version,
            })
            .then(onClose, (error: unknown) => {
                if (isNotSubmitted(error)) return
                // It may have executed: show what the ledger has now.
                void queryClient.invalidateQueries({
                    queryKey: tokenQueryKeys.pendingTransfers.all,
                })
                void queryClient.invalidateQueries({
                    queryKey: tokenQueryKeys.holdings.all,
                })
            })
    }

    return (
        <ChoiceDialog
            title={texts.title}
            noun={texts.noun}
            outcome={texts.outcome(`${transfer.amount} ${symbol}`, transfer)}
            label={choice}
            checkFirst="your transfers and your assets"
            isPending={exercise.isPending}
            error={exercise.error}
            warnings={[
                ...(withheld
                    ? [
                          "The token standard v2 transfers didn't load, so this transfer can't be acted on until they do.",
                      ]
                    : []),
                ...(acceptExpired
                    ? [
                          'This transfer expired, so your party can no longer accept it.',
                      ]
                    : []),
            ]}
            onConfirm={confirm}
            onClose={onClose}
        />
    )
}
