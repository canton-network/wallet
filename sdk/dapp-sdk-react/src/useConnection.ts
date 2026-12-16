// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { StatusEvent } from '@canton-network/dapp-sdk'
import { useSyncExternalStore } from 'react'

import { useDappStore } from './context.ts'
import { isConnected } from './store.ts'

export interface Connection {
    /**
     * The status the wallet last reported. `undefined` until a session
     * starts, and after `disconnect()`.
     */
    status: StatusEvent | undefined
    isConnected: boolean
    /** `init()` has finished, so `isConnected` is known. */
    isInitialized: boolean
    /** The last error of start-up, `connect`, `disconnect`, `open` or listing the accounts. */
    error: Error | undefined
    /** Opens the wallet picker. Sets `error` if connecting fails, and doesn't reject. */
    connect: () => Promise<void>
    /** Ends the session. Sets `error` if the wallet refuses, and doesn't reject. */
    disconnect: () => Promise<void>
    /** Opens the wallet's UI. Sets `error` if it fails, and doesn't reject. */
    open: () => Promise<void>
}

/** The connection to the wallet, and the functions that change it. */
export function useConnection(): Connection {
    const store = useDappStore()
    const state = useSyncExternalStore(
        store.subscribe,
        store.getState,
        store.getState
    )

    return {
        status: state.status,
        isConnected: isConnected(state.status),
        isInitialized: state.isInitialized,
        error: state.error,
        connect: store.connect,
        disconnect: store.disconnect,
        open: store.open,
    }
}
