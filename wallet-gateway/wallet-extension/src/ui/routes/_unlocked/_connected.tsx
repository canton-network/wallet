// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { AmuletProvider } from '@canton-network/core-wallet-ui-components/react/token'
import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'

import { ExtensionTokenProvider } from '@/ui/features/assets/index.ts'
import { connectionStatusQuery } from '@/ui/features/sessions/index.ts'
import { getTokenClient } from '@/ui/lib/token-client.ts'

/** The pages that need a network. Sends the user to /connect without one. */
export const Route = createFileRoute('/_unlocked/_connected')({
    beforeLoad: async ({ context }) => {
        const status = await context.queryClient.query(connectionStatusQuery())
        if (status !== 'connected') {
            throw redirect({ to: '/connect' })
        }
    },
    component: ConnectedLayout,
})

function ConnectedLayout() {
    return (
        <ExtensionTokenProvider>
            <AmuletProvider client={getTokenClient()}>
                <Outlet />
            </AmuletProvider>
        </ExtensionTokenProvider>
    )
}
