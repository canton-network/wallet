// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    NetworkCard,
    PageHeader,
    Pagination,
} from '@canton-network/core-wallet-ui-components/react'
import Add from '@mui/icons-material/Add'
import Alert from '@mui/material/Alert'
import Stack from '@mui/material/Stack'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'

import { ButtonLink } from '@/ui/components/ButtonLink.tsx'
import { PageLoader } from '@/ui/components/feedback.tsx'
import { useConnectedSession } from '@/ui/features/sessions/index.ts'

import { networksQuery } from './api.ts'
import { BackToConnect } from './BackToConnect.tsx'
import { usePage } from './paging.ts'

const PAGE_SIZE = 3

export function NetworksPage() {
    const navigate = useNavigate()
    const networks = useQuery(networksQuery())
    const session = useConnectedSession()
    const { page, setPage, total, pageItems } = usePage(
        networks.data,
        PAGE_SIZE
    )

    return (
        <>
            <BackToConnect />
            <PageHeader heading="Networks">
                <ButtonLink
                    to="/networks/add"
                    variant="contained"
                    size="small"
                    startIcon={<Add />}
                    sx={{ borderRadius: 99, px: 2 }}
                >
                    New
                </ButtonLink>
            </PageHeader>

            {networks.isError ? (
                <Alert severity="error">
                    Couldn't load the networks. {networks.error.message}
                </Alert>
            ) : networks.isPending ? (
                <PageLoader />
            ) : total === 0 ? (
                <Alert severity="info">No networks configured.</Alert>
            ) : (
                <Stack spacing={2}>
                    {pageItems.map((network) => (
                        <NetworkCard
                            key={network.id}
                            network={network}
                            activeSession={session?.network.id === network.id}
                            // The pages never receive the access token.
                            showAccessToken={false}
                            onNetworkReview={(event) =>
                                void navigate({
                                    to: '/networks/$networkId',
                                    params: { networkId: event.network.id },
                                })
                            }
                        />
                    ))}
                    {total > PAGE_SIZE && (
                        <Pagination
                            total={total}
                            pageSize={PAGE_SIZE}
                            page={page}
                            onPageChange={(event) => setPage(event.page)}
                        />
                    )}
                </Stack>
            )}
        </>
    )
}
