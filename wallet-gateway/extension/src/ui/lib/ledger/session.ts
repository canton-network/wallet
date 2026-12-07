// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { DappSyncProvider } from '@canton-network/core-provider-dapp'
import type { StatusEvent } from '@canton-network/core-wallet-dapp-rpc-client'

export interface LedgerSessionDeps<Sdk> {
    provider: DappSyncProvider
    createSdk: (provider: DappSyncProvider, accessToken: string) => Promise<Sdk>
}

export interface LedgerSession<Sdk> {
    /** Connects on first use, and again after the session ended. */
    sdk(): Promise<Sdk>
}

/** The session and network a status is for; none while disconnected. */
function sessionKey(status: StatusEvent): string | undefined {
    if (!status.connection.isConnected || !status.session) return undefined
    return `${status.network?.networkId}|${status.session.accessToken}`
}

/**
 * A page's connection to the extension's own wallet as a dApp, and the
 * wallet SDK on it. The SDK is built once per session and network: a
 * `statusChanged` that ends the session, switches the network or changes
 * the token drops it.
 */
export function createLedgerSession<Sdk>({
    provider,
    createSdk,
}: LedgerSessionDeps<Sdk>): LedgerSession<Sdk> {
    /** `key` is set once the build knows which session it is for. */
    type Build = { key?: string; sdk: Promise<Sdk> }
    let current: Build | undefined

    provider.on<StatusEvent>('statusChanged', (status) => {
        const key = sessionKey(status)
        // `connect` also sends a connected `statusChanged`, while building.
        const stale =
            key === undefined ||
            (current?.key !== undefined && current.key !== key)
        if (stale) current = undefined
    })

    async function build(onSession: (key: string) => void): Promise<Sdk> {
        const connected = await provider.request({ method: 'connect' })
        if (!connected.isConnected) {
            throw new Error(connected.reason ?? 'Not connected to the wallet')
        }
        const status = await provider.request({ method: 'status' })
        const key = sessionKey(status)
        if (!key || !status.session) {
            throw new Error('Not connected to the wallet')
        }
        onSession(key)
        return createSdk(provider, status.session.accessToken)
    }

    return {
        sdk() {
            if (!current) {
                const entry: Build = {
                    sdk: build((key) => (entry.key = key)),
                }
                entry.sdk.catch(() => {
                    if (current === entry) current = undefined
                })
                current = entry
            }
            return current.sdk
        },
    }
}
