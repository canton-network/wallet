// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { refreshTransactionHistory } from '@canton-network/core-wallet-ui-components/react/token'
import { createFileRoute } from '@tanstack/react-router'

import { HistoryPage } from '@/ui/features/history/index.ts'

export const Route = createFileRoute('/_unlocked/_connected/history/')({
    // Each visit reads the newest chunk again, without waiting for it.
    // A preload on hover is no visit, and a click right after it would
    // reuse its loader run, so the route doesn't preload.
    preload: false,
    loader: ({ context }) => {
        void refreshTransactionHistory(context.queryClient)
    },
    component: HistoryPage,
})
