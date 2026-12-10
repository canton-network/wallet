// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { Wallet } from '@canton-network/dapp-sdk'
import { useSyncExternalStore } from 'react'

import { useDappStore } from './context.ts'

export interface Accounts {
    /** The accounts of the connected session. Empty while disconnected. */
    accounts: Wallet[]
    /** The account the wallet marks as primary, if any. */
    primaryAccount: Wallet | undefined
    /** Lists the accounts again. Sets `useConnection().error` if it fails. */
    refresh: () => Promise<void>
}

/** The accounts of the connected session. Updates on `accountsChanged`. */
export function useAccounts(): Accounts {
    const store = useDappStore()
    const { accounts } = useSyncExternalStore(
        store.subscribe,
        store.getState,
        store.getState
    )

    return {
        accounts,
        primaryAccount: accounts.find((account) => account.primary),
        refresh: store.refreshAccounts,
    }
}
