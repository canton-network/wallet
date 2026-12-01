// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    allocationLegAction,
    getInsufficientLegIds,
    useAggregatedHoldings,
    useAllocationRequests,
    type AllocationLeg,
    type AllocationLegAction,
    type AllocationRequest,
} from '@canton-network/core-wallet-ui-components/react/token'
import Alert from '@mui/material/Alert'
import Button from '@mui/material/Button'
import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import Divider from '@mui/material/Divider'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useState } from 'react'

import { PageLoader } from '@/ui/components/feedback.tsx'
import { PartyPage } from '@/ui/components/PartyPage.tsx'
import { useHasExpired, useSymbol } from '@/ui/features/transfers/index.ts'

import { AllocationChoiceDialog } from './AllocationChoiceDialog.tsx'

interface Choosing {
    request: AllocationRequest
    leg: AllocationLeg
    choice: AllocationLegAction
}

export function AllocationsPage() {
    return (
        <PartyPage heading="Allocations">
            {(partyId) => <Requests partyId={partyId} />}
        </PartyPage>
    )
}

function Requests({ partyId }: { partyId: string }) {
    const pending = useAllocationRequests(partyId)
    const holdings = useAggregatedHoldings(partyId)
    const [choosing, setChoosing] = useState<Choosing>()

    if (pending.error) {
        return (
            <Alert
                severity="error"
                action={
                    <Button
                        color="inherit"
                        size="small"
                        onClick={pending.refetch}
                    >
                        Retry
                    </Button>
                }
            >
                Couldn't load the allocation requests. {pending.error.message}
            </Alert>
        )
    }
    if (pending.isLoading) return <PageLoader />

    return (
        <>
            {pending.requests.length === 0 && (
                <Alert severity="info">
                    No allocation requests include your party.
                </Alert>
            )}
            {pending.requests.map((request) => (
                <RequestCard
                    key={request.contractId}
                    partyId={partyId}
                    request={request}
                    // Until the holdings load, the ledger checks the balance.
                    insufficientLegIds={
                        holdings.isLoading || holdings.isError
                            ? new Set()
                            : getInsufficientLegIds(
                                  partyId,
                                  request.transferLegs,
                                  holdings.instruments
                              )
                    }
                    onChoose={(leg, choice) =>
                        setChoosing({ request, leg, choice })
                    }
                />
            ))}
            {choosing && (
                <AllocationChoiceDialog
                    partyId={partyId}
                    request={choosing.request}
                    leg={choosing.leg}
                    choice={choosing.choice}
                    onClose={() => setChoosing(undefined)}
                />
            )}
        </>
    )
}

function RequestCard({
    partyId,
    request,
    insufficientLegIds,
    onChoose,
}: {
    partyId: string
    request: AllocationRequest
    insufficientLegIds: ReadonlySet<string>
    onChoose: (leg: AllocationLeg, choice: AllocationLegAction) => void
}) {
    const { settlement } = request
    // Rerenders when the time to allocate ends, so Allocate goes.
    useHasExpired(settlement.allocateBefore)

    return (
        <Card variant="outlined">
            <CardContent>
                <Typography
                    variant="subtitle1"
                    component="h2"
                    sx={{ wordBreak: 'break-all' }}
                >
                    Settlement {settlement.settlementRef.id}
                </Typography>
                <Typography variant="body2" sx={{ wordBreak: 'break-all' }}>
                    Executor {settlement.executor}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                    Allocate before{' '}
                    {new Date(settlement.allocateBefore).toLocaleString()}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                    Settle before{' '}
                    {new Date(settlement.settleBefore).toLocaleString()}
                </Typography>
                <Stack divider={<Divider />} spacing={1} sx={{ mt: 1 }}>
                    {request.transferLegs.map((leg) => (
                        <LegRow
                            key={leg.transferLegId}
                            partyId={partyId}
                            leg={leg}
                            action={allocationLegAction(
                                partyId,
                                settlement,
                                leg
                            )}
                            insufficient={insufficientLegIds.has(
                                leg.transferLegId
                            )}
                            onChoose={(choice) => onChoose(leg, choice)}
                        />
                    ))}
                </Stack>
            </CardContent>
        </Card>
    )
}

function LegRow({
    partyId,
    leg,
    action,
    insufficient,
    onChoose,
}: {
    partyId: string
    leg: AllocationLeg
    action: AllocationLegAction | undefined
    insufficient: boolean
    onChoose: (choice: AllocationLegAction) => void
}) {
    const { sender, receiver, amount } = leg.transferLeg
    const symbol = useSymbol(leg.transferLeg)
    const sends = sender === partyId
    const allocated = leg.allocations.length > 0
    const state = allocated
        ? 'Allocated'
        : sends
          ? 'Not allocated'
          : 'Waiting for sender'
    const lowBalance = action === 'Allocate' && insufficient

    return (
        <div>
            <Typography variant="body2" sx={{ wordBreak: 'break-all' }}>
                {sends
                    ? `You send to ${receiver}`
                    : `You receive from ${sender}`}
            </Typography>
            <Typography variant="body2">
                {amount} {symbol}
            </Typography>
            <Typography variant="body2" color="text.secondary">
                {state}
            </Typography>
            {action && (
                <Button
                    size="small"
                    sx={{ mt: 1 }}
                    disabled={lowBalance}
                    onClick={() => onChoose(action)}
                >
                    {action}
                </Button>
            )}
            {lowBalance && (
                <Typography variant="body2" color="warning.main">
                    Your party's available balance is too low to allocate this
                    transfer.
                </Typography>
            )}
        </div>
    )
}
