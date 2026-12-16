// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { createFileRoute } from '@tanstack/react-router'

import { NetworkEditPage } from '@/ui/features/networks/index.ts'

export const Route = createFileRoute('/_unlocked/networks/$networkId')({
    component: NetworkRoute,
})

function NetworkRoute() {
    const { networkId } = Route.useParams()
    return <NetworkEditPage networkId={networkId} />
}
