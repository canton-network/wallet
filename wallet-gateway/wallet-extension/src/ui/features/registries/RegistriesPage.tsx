// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { PageHeader } from '@canton-network/core-wallet-ui-components/react'
import Alert from '@mui/material/Alert'
import Button from '@mui/material/Button'
import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import type { RegistryEntry } from '@/background/token/service.ts'
import { PageLoader } from '@/ui/components/feedback.tsx'

import { AddRegistryDialog } from './AddRegistryDialog.tsx'
import { registriesQuery, useRestoreDefaultRegistries } from './api.ts'
import { RemoveRegistryDialog } from './RemoveRegistryDialog.tsx'

export function RegistriesPage() {
    const registries = useQuery(registriesQuery())
    const restore = useRestoreDefaultRegistries()
    // An open dialog keeps the network of the list it was opened from, so
    // a refetch on another network can't move its write there.
    const [adding, setAdding] = useState<string>()
    const [removing, setRemoving] = useState<{
        networkId: string
        url: string
    }>()
    const networkId = registries.data?.networkId

    return (
        <>
            <PageHeader heading="Registries" />

            <Stack direction="row" spacing={1} sx={{ mb: 2 }}>
                <Button
                    variant="contained"
                    disabled={networkId === undefined}
                    onClick={() => setAdding(networkId)}
                >
                    Add registry
                </Button>
                <Button
                    disabled={networkId === undefined}
                    onClick={() => networkId && restore.mutate(networkId)}
                    loading={restore.isPending}
                >
                    Restore defaults
                </Button>
            </Stack>

            {restore.isError && (
                <Alert severity="error" sx={{ mb: 2 }}>
                    Couldn't restore the default registries.{' '}
                    {restore.error.message}
                </Alert>
            )}

            {registries.isError ? (
                <Alert
                    severity="error"
                    action={
                        <Button
                            color="inherit"
                            size="small"
                            onClick={() => void registries.refetch()}
                        >
                            Retry
                        </Button>
                    }
                >
                    Couldn't load the registries. {registries.error.message}
                </Alert>
            ) : registries.isPending ? (
                <PageLoader />
            ) : registries.data.registries.length === 0 ? (
                <Alert severity="info">
                    This network has no registries. Your holdings stay listed,
                    but without their names and symbols, and you can't transfer
                    them.
                </Alert>
            ) : (
                <Stack spacing={2}>
                    {registries.data.registries.map((registry) => (
                        <RegistryCard
                            key={registry.url}
                            registry={registry}
                            onRemove={() =>
                                setRemoving({
                                    networkId: registries.data.networkId,
                                    url: registry.url,
                                })
                            }
                        />
                    ))}
                </Stack>
            )}

            {adding && (
                <AddRegistryDialog
                    networkId={adding}
                    onClose={() => setAdding(undefined)}
                />
            )}
            {removing && (
                <RemoveRegistryDialog
                    networkId={removing.networkId}
                    url={removing.url}
                    onClose={() => setRemoving(undefined)}
                />
            )}
        </>
    )
}

function RegistryCard({
    registry,
    onRemove,
}: {
    registry: RegistryEntry
    onRemove: () => void
}) {
    return (
        <Card variant="outlined">
            <CardContent>
                <Typography
                    variant="subtitle1"
                    component="h2"
                    sx={{ wordBreak: 'break-all' }}
                >
                    {registry.url}
                </Typography>
                {registry.adminId === undefined ? (
                    <Typography
                        variant="body2"
                        color="error"
                        sx={{ wordBreak: 'break-word' }}
                    >
                        {registry.error}
                    </Typography>
                ) : (
                    <Typography
                        variant="body2"
                        color="text.secondary"
                        sx={{ wordBreak: 'break-all' }}
                    >
                        Admin party: {registry.adminId}
                    </Typography>
                )}
                <Button size="small" sx={{ mt: 1 }} onClick={onRemove}>
                    Remove
                </Button>
            </CardContent>
        </Card>
    )
}
