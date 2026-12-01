// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    tokenQueryKeys,
    useCreateAllocation,
    useWithdrawAllocation,
    type AllocationLeg,
    type AllocationLegAction,
    type AllocationRequest,
} from '@canton-network/core-wallet-ui-components/react/token'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { isNotSubmitted } from '@/shared/transfer-errors.ts'
import { ChoiceDialog } from '@/ui/components/ChoiceDialog.tsx'
import {
    hasExpired,
    useHasExpired,
    useSymbol,
} from '@/ui/features/transfers/index.ts'

const TEXTS: Record<
    AllocationLegAction,
    {
        title: string
        /** What the choice is called after "The". */
        noun: string
        outcome: (
            amount: string,
            leg: AllocationLeg,
            request: AllocationRequest
        ) => string
    }
> = {
    Allocate: {
        title: 'Allocate this transfer?',
        noun: 'allocation',
        outcome: (amount, { transferLeg }, { settlement }) =>
            `${amount} to ${transferLeg.receiver} is locked until ${settlement.executor} settles the trade or the allocation is withdrawn.`,
    },
    Withdraw: {
        title: 'Withdraw this allocation?',
        noun: 'withdrawal',
        outcome: (amount, { transferLeg }) =>
            `${amount} to ${transferLeg.receiver} goes back to your party.`,
    },
}

/** Confirms Allocate or Withdraw on a transfer leg, then makes the call. */
export function AllocationChoiceDialog({
    partyId,
    request,
    leg,
    choice,
    onClose,
}: {
    partyId: string
    request: AllocationRequest
    leg: AllocationLeg
    choice: AllocationLegAction
    onClose: () => void
}) {
    const create = useCreateAllocation()
    const withdraw = useWithdrawAllocation()
    const mutation = choice === 'Allocate' ? create : withdraw
    const queryClient = useQueryClient()
    const symbol = useSymbol(leg.transferLeg)
    const texts = TEXTS[choice]
    const { allocateBefore } = request.settlement
    // The timer can fire late, for example after the computer slept, so
    // confirming checks the deadline again.
    const [expiredOnConfirm, setExpiredOnConfirm] = useState(false)
    const expired = useHasExpired(allocateBefore) || expiredOnConfirm
    // A call already sent keeps its controls until it settles.
    const allocateExpired =
        choice === 'Allocate' && expired && !mutation.isPending

    const call = (): Promise<void> => {
        if (choice === 'Withdraw') {
            return withdraw.mutateAsync({
                party: partyId,
                contractId: leg.allocations[0]!.contractId,
                instrumentId: leg.transferLeg.instrumentId,
            })
        }
        return create.mutateAsync({
            party: partyId,
            allocationSpecification: {
                settlement: request.settlement,
                transferLegId: leg.transferLegId,
                transferLeg: leg.transferLeg,
            },
        })
    }

    const confirm = () => {
        if (choice === 'Allocate' && hasExpired(allocateBefore)) {
            setExpiredOnConfirm(true)
            return
        }
        // Not `mutate`'s callbacks: they don't run once the dialog unmounts,
        // and an unknown outcome must still refresh the list.
        void call().then(onClose, (error: unknown) => {
            if (isNotSubmitted(error)) return
            // It may have executed: show what the ledger has now.
            void queryClient.invalidateQueries({
                queryKey: tokenQueryKeys.allocations.forParty(partyId),
            })
            void queryClient.invalidateQueries({
                queryKey: tokenQueryKeys.holdings.forParty(partyId),
            })
        })
    }

    return (
        <ChoiceDialog
            title={texts.title}
            noun={texts.noun}
            outcome={texts.outcome(
                `${leg.transferLeg.amount} ${symbol}`,
                leg,
                request
            )}
            label={choice}
            checkFirst="your allocations and your assets"
            isPending={mutation.isPending}
            error={mutation.error}
            warnings={
                allocateExpired
                    ? [
                          'The time to allocate has passed, so your party can no longer allocate this transfer.',
                      ]
                    : []
            }
            onConfirm={confirm}
            onClose={onClose}
        />
    )
}
