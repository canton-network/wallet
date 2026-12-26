// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { PageHeader } from '@canton-network/core-wallet-ui-components/react'
import Alert from '@mui/material/Alert'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import { useQuery } from '@tanstack/react-query'
import { Fragment, useMemo, useState, type ReactNode } from 'react'

import { PageLoader } from '@/ui/components/feedback.tsx'
import { toTokenWallets } from '@/ui/features/assets/index.ts'
import { walletsQuery } from '@/ui/features/parties/index.ts'

/** A page for one of the user's parties, the primary by default. */
export function PartyPage({
    heading,
    children,
}: {
    heading: string
    children: (partyId: string) => ReactNode
}) {
    const wallets = useQuery(walletsQuery())
    const tokenWallets = useMemo(
        () => toTokenWallets(wallets.data ?? []),
        [wallets.data]
    )
    const [selected, setSelected] = useState<string>()
    const partyId =
        selected ??
        (tokenWallets.find((wallet) => wallet.primary) ?? tokenWallets[0])
            ?.partyId

    return (
        <>
            <PageHeader heading={heading} />

            {wallets.isError ? (
                <Alert severity="error">
                    Couldn't load the parties. {wallets.error.message}
                </Alert>
            ) : wallets.isPending ? (
                <PageLoader />
            ) : !partyId ? (
                <Alert severity="info">You have no allocated parties.</Alert>
            ) : (
                <Stack spacing={2}>
                    <TextField
                        select
                        label="Party"
                        value={partyId}
                        onChange={(event) => setSelected(event.target.value)}
                    >
                        {tokenWallets.map((wallet) => (
                            <MenuItem
                                key={wallet.partyId}
                                value={wallet.partyId}
                            >
                                {wallet.hint}
                            </MenuItem>
                        ))}
                    </TextField>
                    {/* A new party drops the old one's unsubmitted dialog. */}
                    <Fragment key={partyId}>{children(partyId)}</Fragment>
                </Stack>
            )}
        </>
    )
}
