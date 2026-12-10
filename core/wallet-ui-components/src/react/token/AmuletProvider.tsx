// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { useMemo, type ReactNode } from 'react'

import type { AmuletClient } from './amulet-client.ts'
import { AmuletContext } from './AmuletContext.ts'

export interface AmuletProviderProps {
    client: AmuletClient | undefined
    children: ReactNode
}

/** Gives the Amulet hooks their client, next to `TokenProvider`. */
export function AmuletProvider({ client, children }: AmuletProviderProps) {
    const value = useMemo(() => ({ client }), [client])
    return <AmuletContext value={value}>{children}</AmuletContext>
}
