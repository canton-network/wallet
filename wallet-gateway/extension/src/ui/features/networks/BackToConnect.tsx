// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { BackLink } from '@canton-network/core-wallet-ui-components/react'
import Box from '@mui/material/Box'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'

import { connectionStatusQuery } from '@/ui/features/sessions/index.ts'

/** While signed out, leads back to the Connect page these pages are reached from. */
export function BackToConnect() {
    const navigate = useNavigate()
    const status = useQuery(connectionStatusQuery())
    // Hidden until the status is known, so it doesn't flash for signed-in users.
    if (status.data === undefined || status.data === 'connected') return null
    return (
        <Box sx={{ mb: 1 }}>
            <BackLink
                label="Back to connect"
                onClick={() => void navigate({ to: '/connect' })}
            />
        </Box>
    )
}
