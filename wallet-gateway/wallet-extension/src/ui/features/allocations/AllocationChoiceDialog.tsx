// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    tokenQueryKeys,
    useCreateAllocation,
    useWithdrawAllocation,
    type AllocationLeg,
    type AllocationLegAction,
    type AllocationRequest,
    type AllocationRequestsResult,
} from '@canton-network/core-wallet-ui-components/react/token'
import { useQueryClient } from '@tanstack/react-query'
import { useReducer, useState } from 'react'

import { isNotSubmitted } from '@/shared/transfer-errors.ts'
import { ChoiceDialog } from '@/ui/components/ChoiceDialog.tsx'
import { useHasExpired, useSymbol } from '@/ui/features/transfers/index.ts'

import { legOffer, type AllocateBlock, type Holdings } from './leg-offer.ts'

/** The choice the user picked on a leg, found again in the current data. */
export interface Choosing {
    requestId: string
    transferLegId: string
    choice: AllocationLegAction
}

interface Target {
    request: AllocationRequest
    leg: AllocationLeg
}

const TEXTS: Record<
    AllocationLegAction,
    {
        title: string
        /** What the choice is called after "The". */
        noun: string
        outcome: (amount: string, target: Target) => string
        /** Why the leg no longer offers the choice. */
        gone: string
    }
> = {
    Allocate: {
        title: 'Allocate this transfer?',
        noun: 'allocation',
        outcome: (amount, { leg, request }) =>
            `${amount} to ${leg.transferLeg.receiver} is locked until ${request.settlement.executor} settles the trade or the allocation is withdrawn.`,
        gone: 'Your party can no longer allocate this transfer: it is allocated already, or the time to allocate has passed.',
    },
    Withdraw: {
        title: 'Withdraw this allocation?',
        noun: 'withdrawal',
        outcome: (amount, { leg }) =>
            `${amount} to ${leg.transferLeg.receiver} goes back to your party.`,
        gone: 'This transfer has no allocation to withdraw any more.',
    },
}

const BLOCKS: Record<AllocateBlock, string> = {
    loading: "Your party's assets are still loading. Allocate waits for them.",
    unavailable:
        "Your party's assets didn't load, so its balance can't be checked.",
    insufficient:
        "Your party's available balance is too low to allocate this transfer.",
}

function find(
    { requests }: AllocationRequestsResult,
    { requestId, transferLegId }: Choosing
): Target | undefined {
    const request = requests.find(
        (candidate) => candidate.contractId === requestId
    )
    const leg = request?.transferLegs.find(
        (candidate) => candidate.transferLegId === transferLegId
    )
    return request && leg ? { request, leg } : undefined
}

/**
 * Confirms Allocate or Withdraw on a transfer leg, then makes the call. It
 * offers the choice only while the current data does, as the row would.
 */
export function AllocationChoiceDialog({
    partyId,
    choosing,
    pending,
    holdings,
    onClose,
}: {
    partyId: string
    choosing: Choosing
    pending: AllocationRequestsResult
    holdings: Holdings
    onClose: () => void
}) {
    const { choice } = choosing
    const create = useCreateAllocation()
    const withdraw = useWithdrawAllocation()
    const mutation = choice === 'Allocate' ? create : withdraw
    const queryClient = useQueryClient()
    const texts = TEXTS[choice]

    // The dialog opens from a row, so the leg is there at first. Keep the
    // last one found to describe it once the data no longer has it.
    const current = find(pending, choosing)
    const [shown, setShown] = useState(current!)
    if (
        current &&
        (current.request !== shown.request || current.leg !== shown.leg)
    ) {
        setShown(current)
    }
    const symbol = useSymbol(shown.leg.transferLeg)
    // Rerenders when the time to allocate ends. The timer can fire late, for
    // example after the computer slept, so confirming checks again.
    useHasExpired(shown.request.settlement.allocateBefore)
    const [, recheck] = useReducer((count: number) => count + 1, 0)

    /** Why the choice can't be made on the current data, if it can't. */
    const withheld = (): string | undefined => {
        if (pending.error || pending.isLoading) {
            return "Your allocation requests didn't load, so this choice can't be checked against them."
        }
        if (!current) {
            return 'This transfer leg is no longer in your allocation requests.'
        }
        const offer = legOffer(partyId, current.request, current.leg, holdings)
        if (offer.action !== choice) return texts.gone
        return offer.blocked && BLOCKS[offer.blocked]
    }

    // A call already sent keeps its controls and its outcome, whatever the
    // data shows meanwhile.
    const sent =
        mutation.isPending ||
        (mutation.error !== null && !isNotSubmitted(mutation.error))
    const reason = sent ? undefined : withheld()

    const call = ({ request, leg }: Target): Promise<void> => {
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
        if (!current || withheld()) {
            recheck()
            return
        }
        // Not `mutate`'s callbacks: they don't run once the dialog unmounts,
        // and an unknown outcome must still refresh the list.
        void call(current).then(onClose, (error: unknown) => {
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
                `${shown.leg.transferLeg.amount} ${symbol}`,
                shown
            )}
            label={choice}
            checkFirst="your allocations and your assets"
            isPending={mutation.isPending}
            error={mutation.error}
            warnings={reason ? [reason] : []}
            onConfirm={confirm}
            onClose={onClose}
        />
    )
}
