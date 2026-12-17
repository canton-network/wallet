// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { createFileRoute } from '@tanstack/react-router'

import { SettingsPage } from '@/ui/features/settings/index.ts'

export const Route = createFileRoute('/_unlocked/_connected/settings/')({
    component: SettingsPage,
})
