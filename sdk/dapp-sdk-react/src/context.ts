// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { createContext, useContext } from 'react'

import type { DappStore } from './store.ts'

export const DappContext = createContext<DappStore | null>(null)

export function useDappStore(): DappStore {
    const store = useContext(DappContext)
    if (!store) {
        throw new Error('dApp SDK hooks must be used within a DappProvider')
    }
    return store
}
