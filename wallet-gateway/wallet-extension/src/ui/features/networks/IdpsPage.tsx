// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    IdpCard,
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

import { idpsQuery } from './api.ts'
import { BackToConnect } from './BackToConnect.tsx'
import { usePage } from './paging.ts'

const PAGE_SIZE = 4

export function IdpsPage() {
    const navigate = useNavigate()
    const idps = useQuery(idpsQuery())
    const { page, setPage, total, pageItems } = usePage(idps.data, PAGE_SIZE)

    return (
        <>
            <BackToConnect />
            <PageHeader heading="Identity providers">
                <ButtonLink
                    to="/idps/add"
                    variant="contained"
                    size="small"
                    startIcon={<Add />}
                    sx={{ borderRadius: 99, px: 2 }}
                >
                    New
                </ButtonLink>
            </PageHeader>

            {idps.isError ? (
                <Alert severity="error">
                    Couldn't load the identity providers. {idps.error.message}
                </Alert>
            ) : idps.isPending ? (
                <PageLoader />
            ) : total === 0 ? (
                <Alert severity="info">No identity providers configured.</Alert>
            ) : (
                <Stack spacing={2}>
                    {pageItems.map((idp) => (
                        <IdpCard
                            key={idp.id}
                            idp={idp}
                            onIdpReview={(event) =>
                                void navigate({
                                    to: '/idps/$idpId',
                                    params: { idpId: event.idp.id },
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
