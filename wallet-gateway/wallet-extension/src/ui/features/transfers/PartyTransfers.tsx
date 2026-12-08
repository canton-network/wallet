// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type {
    PendingTransfer,
    PendingTransfersResult,
} from '@canton-network/core-wallet-ui-components/react/token'
import Alert from '@mui/material/Alert'
import Button from '@mui/material/Button'
import type { ReactNode } from 'react'

import { PageLoader } from '@/ui/components/feedback.tsx'

import { isActionable } from './is-actionable.ts'

/**
 * The loaded transfers, with an alert for the versions that failed and,
 * when none loaded, `No transfers wait for {waitingFor}.`
 */
export function TransferList({
    pending,
    waitingFor,
    children,
}: {
    pending: PendingTransfersResult
    waitingFor: string
    children: (transfer: PendingTransfer, actionable: boolean) => ReactNode
}) {
    const retry = (
        <Button color="inherit" size="small" onClick={pending.refetch}>
            Retry
        </Button>
    )
    const failures = pending.failures.map(
        ({ version, error }) =>
            `Couldn't load the token standard ${version} transfers. ${error.message}`
    )

    const loaded = (['v1', 'v2'] as const).filter(
        (version) =>
            !pending.failures.some((failure) => failure.version === version)
    )

    if (pending.isError) {
        return (
            <Alert severity="error" action={retry}>
                {failures.join(' ')}
            </Alert>
        )
    }
    if (pending.isLoading) return <PageLoader />

    return (
        <>
            {failures.length > 0 && (
                <Alert severity="warning" action={retry}>
                    {failures.join(' ')}
                </Alert>
            )}
            {pending.transfers.length === 0 && (
                <Alert severity="info">
                    {failures.length === 0
                        ? `No transfers wait for ${waitingFor}.`
                        : `No token standard ${loaded.join(' or ')} transfers wait for ${waitingFor}.`}
                </Alert>
            )}
            {pending.transfers.map((transfer) =>
                children(transfer, isActionable(pending, transfer))
            )}
        </>
    )
}
