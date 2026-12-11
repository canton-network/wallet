// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { createFileRoute } from '@tanstack/react-router'

import { IdpEditPage } from '@/ui/features/networks/index.ts'

export const Route = createFileRoute('/_unlocked/idps/$idpId')({
    component: IdpRoute,
})

function IdpRoute() {
    const { idpId } = Route.useParams()
    return <IdpEditPage idpId={idpId} />
}
