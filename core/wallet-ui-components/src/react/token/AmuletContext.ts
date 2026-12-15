// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { createContext, useContext } from 'react'

import type { AmuletClient } from './amulet-client.ts'

export const AmuletContext = createContext<{
    client: AmuletClient | undefined
} | null>(null)

export function useAmuletClient(): AmuletClient | undefined {
    const value = useContext(AmuletContext)
    if (!value) {
        throw new Error('useAmuletClient must be used within an AmuletProvider')
    }
    return value.client
}
