// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    errorCodes,
    type StatusEvent,
    type Wallet,
} from '@canton-network/dapp-sdk'

import { normalizeAccounts } from './accounts.ts'
import { toError } from './errors.ts'
import type { DappInitOptions, DappSdk } from './types.ts'

export interface DappState {
    /** `init()` has finished, so `status` says whether a session exists. */
    isInitialized: boolean
    /**
     * The status the wallet last reported. `undefined` until a session
     * starts, and after `disconnect()`.
     */
    status: StatusEvent | undefined
    /** The accounts of the connected session. Empty while disconnected. */
    accounts: Wallet[]
    /** The last error of start-up, `connect`, `disconnect`, `open` or listing the accounts. */
    error: Error | undefined
}

export interface DappStore {
    sdk: DappSdk
    getState(): DappState
    subscribe(listener: () => void): () => void
    /**
     * Calls `init(options)`, reads the status of a restored session, and
     * follows the SDK's events. Returns a function that stops following them.
     */
    start(options?: DappInitOptions): () => void
    /** Opens the wallet picker. Stores an error, and doesn't reject. */
    connect(): Promise<void>
    /** Ends the session. Stores an error, and doesn't reject. */
    disconnect(): Promise<void>
    /** Opens the wallet's UI. Stores an error, and doesn't reject. */
    open(): Promise<void>
    /** Lists the accounts again. Stores an error, and doesn't reject. */
    refreshAccounts(): Promise<void>
}

const initialState: DappState = {
    isInitialized: false,
    status: undefined,
    accounts: [],
    error: undefined,
}

export const isConnected = (status: StatusEvent | undefined): boolean =>
    status?.connection.isConnected ?? false

// status() rejects with this code when there is no session to restore
const isNotConnected = (error: unknown): boolean =>
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === errorCodes.provider.unauthorized

export function createDappStore(sdk: DappSdk): DappStore {
    let state = initialState
    const subscribers = new Set<() => void>()
    // Changes whenever a session starts or ends, so the accounts of an
    // earlier session never replace those of the current one
    let session = 0

    const set = (patch: Partial<DappState>) => {
        state = { ...state, ...patch }
        for (const subscriber of subscribers) subscriber()
    }

    const refreshAccounts = async () => {
        const current = session
        try {
            const accounts = normalizeAccounts(await sdk.listAccounts())
            if (current === session) set({ accounts })
        } catch (error) {
            if (current === session) set({ error: toError(error) })
        }
    }

    /** Starts a new session, or ends the current one. */
    const startSession = (status: StatusEvent | undefined) => {
        session++
        set({ status, accounts: [] })
        if (isConnected(status)) void refreshAccounts()
    }

    const onStatusChanged = (status: StatusEvent) => {
        if (isConnected(status) && isConnected(state.status)) {
            set({ status })
        } else {
            startSession(status)
        }
    }

    const onAccountsChanged = (accounts: unknown) => {
        set({ accounts: normalizeAccounts(accounts) })
    }

    return {
        sdk,
        getState: () => state,

        subscribe(subscriber) {
            subscribers.add(subscriber)
            return () => subscribers.delete(subscriber)
        },

        start(options) {
            let active = true

            void sdk.onStatusChanged(onStatusChanged)
            void sdk.onConnected(startSession)
            void sdk.onAccountsChanged(onAccountsChanged)

            sdk.init(options)
                .then(() => sdk.status())
                .then(
                    (status) => {
                        if (active) startSession(status)
                    },
                    (error: unknown) => {
                        if (active && !isNotConnected(error)) {
                            set({ error: toError(error) })
                        }
                    }
                )
                .finally(() => {
                    if (active) set({ isInitialized: true })
                })

            return () => {
                active = false
                void sdk.removeOnStatusChanged(onStatusChanged)
                void sdk.removeOnConnected(startSession)
                void sdk.removeOnAccountsChanged(onAccountsChanged)
            }
        },

        async connect() {
            set({ error: undefined })
            try {
                await sdk.connect()
                startSession(await sdk.status())
            } catch (error) {
                set({ error: toError(error) })
            }
        },

        async disconnect() {
            try {
                await sdk.disconnect()
            } catch (error) {
                set({ error: toError(error) })
            }
            // The SDK reports the end of a session it knew about. This also
            // covers a session it didn't know about.
            if (isConnected(state.status)) startSession(undefined)
        },

        async open() {
            try {
                await sdk.open()
            } catch (error) {
                set({ error: toError(error) })
            }
        },

        refreshAccounts,
    }
}
