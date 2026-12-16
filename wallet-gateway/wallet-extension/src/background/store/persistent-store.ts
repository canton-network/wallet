// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { rpcErrors } from '@canton-network/core-rpc-errors'
import type { AuthContext, Idp } from '@canton-network/core-wallet-auth'
import {
    assertUniqueSelfIssuedAudience,
    type Network,
    referencedIdentityProviderIds,
    type Store,
} from '@canton-network/core-wallet-store'
import type {
    Memory,
    StoreInternal,
    StoreInternalConfig,
} from '@canton-network/core-wallet-store-inmemory'

import type { ExtensionStore, WalletStore } from './index.ts'

/**
 * The proxy saves a snapshot after each write and never after a read,
 * because every save re-encrypts the whole vault. This table tells it which
 * methods are writes. If you add a method to Store, this won't compile until
 * you list it here too.
 */
const KIND = {
    getWallets: 'read',
    getWallet: 'read',
    getWalletByJwt: 'read',
    getAllWallets: 'read',
    getPrimaryWallet: 'read',
    setPrimaryWallet: 'write',
    setAuthPartyWallet: 'write',
    addWallet: 'write',
    updateWallet: 'write',
    removeWallet: 'write',
    getUserRights: 'read',
    setUserRights: 'write',

    getSession: 'read',
    listSessions: 'read',
    setSession: 'write',
    removeSession: 'write',
    getSelfIssuedLoginSession: 'read',
    removeSelfIssuedLoginSession: 'write',
    upgradeSelfIssuedLoginSession: 'write',
    removeExpiredSessions: 'write',

    getIdp: 'read',
    listIdps: 'read',
    updateIdp: 'write',
    addIdp: 'write',
    removeIdp: 'write',

    getNetwork: 'read',
    getCurrentNetwork: 'read',
    getNetworkForTokenVerification: 'read',
    listNetworks: 'read',
    updateNetwork: 'write',
    addNetwork: 'write',
    removeNetwork: 'write',

    setTransaction: 'write',
    setTransactionSigned: 'write',
    setTransactionStatus: 'write',
    getTransaction: 'read',
    getLatestTransactionByCommandId: 'read',
    listTransactions: 'read',
    listAllPendingTransactions: 'read',
    removeTransaction: 'write',
    transactionsCount: 'read',

    setMessageRaw: 'write',
    setMessageRawStatus: 'write',
    getMessageRaw: 'read',
    listMessageRaws: 'read',
    removeMessageRaw: 'write',

    // The extension has no API keys.
    addApiKey: 'unsupported',
    listApiKeys: 'unsupported',
    getApiKey: 'unsupported',
    removeApiKey: 'unsupported',
} as const satisfies Record<keyof Store, 'read' | 'write' | 'unsupported'>

/**
 * Provided by the holder in `wallet-store.ts`, which decides when a store
 * is closed and saves it after each write.
 */
export interface StoreAccess {
    assertOpen(): void
    /**
     * Runs `change` once for every write, then saves the store.
     * Rejects without running `change` once the store is closed.
     */
    write<T>(change: () => Promise<T>): Promise<T>
}

/** Replaces the entry with `entry`'s ID, or adds `entry` at the end. */
function upsert<T extends { id: string }>(entries: T[], entry: T): T[] {
    return entries.some((e) => e.id === entry.id)
        ? entries.map((e) => (e.id === entry.id ? entry : e))
        : [...entries, entry]
}

type ConfigWrites = Pick<
    ExtensionStore,
    'saveNetwork' | 'deleteNetwork' | 'saveIdp' | 'deleteIdp'
>

/**
 * The extension's writes to the networks and IdPs. They edit `config`,
 * which is the store's own config object, so they skip `StoreInternal`'s
 * check for a signed-in user. Each check runs in the same write as its
 * change, so no other write can come in between.
 */
function configWrites(
    config: StoreInternalConfig,
    memory: Memory,
    access: StoreAccess
): ConfigWrites {
    return {
        saveNetwork: (network: Network) =>
            access.write(async () => {
                const idpIds = new Set(config.idps.map((idp) => idp.id))
                const missing = [
                    ...referencedIdentityProviderIds(network),
                ].find((id) => !idpIds.has(id))
                if (missing) {
                    throw new Error(`Identity provider "${missing}" not found`)
                }
                assertUniqueSelfIssuedAudience(
                    config.networks,
                    network,
                    network.id
                )
                config.networks = upsert(config.networks, network)
            }),
        deleteNetwork: (networkId: string) =>
            access.write(async () => {
                config.networks = config.networks.filter(
                    (network) => network.id !== networkId
                )
                // As in the remote's database, the network's parties and
                // activity go too, so a later network with the same ID
                // doesn't inherit them. Sessions stay, because signing out
                // looks the session up to notify its sites.
                for (const storage of memory.values()) {
                    storage.wallets = storage.wallets.filter(
                        (wallet) => wallet.networkId !== networkId
                    )
                    for (const [id, transaction] of storage.transactions) {
                        if (transaction.networkId === networkId) {
                            storage.transactions.delete(id)
                        }
                    }
                    storage.userRightsByNetwork.delete(networkId)
                }
            }),
        saveIdp: (idp: Idp) =>
            access.write(async () => {
                config.idps = upsert(config.idps, idp)
            }),
        deleteIdp: (idpId: string) =>
            access.write(async () => {
                const users = config.networks.filter((network) =>
                    referencedIdentityProviderIds(network).has(idpId)
                )
                if (users.length > 0) {
                    const names = users.map((network) => network.name)
                    throw new Error(
                        `Identity provider "${idpId}" is used by ${names.join(', ')}`
                    )
                }
                config.idps = config.idps.filter((idp) => idp.id !== idpId)
            }),
    }
}

/**
 * Wraps `store` so its writes go through `access.write()`, and its reads
 * and `withAuthContext()` fail once the store is closed. Also adds the
 * extension's own writes, see `ExtensionStore`.
 */
export function persistent(
    store: StoreInternal,
    access: StoreAccess,
    // The same objects as `store`'s config and memory, which the snapshot
    // saves.
    config: StoreInternalConfig,
    memory: Memory
): WalletStore {
    const writes = configWrites(config, memory, access)
    // The proxy adds what `StoreInternal` lacks, so the cast holds.
    return new Proxy(store, {
        get(target, prop, receiver) {
            if (prop === 'withAuthContext') {
                return (context?: AuthContext) => {
                    access.assertOpen()
                    return persistent(
                        target.withAuthContext(context),
                        access,
                        config,
                        memory
                    )
                }
            }
            if (prop === 'removePendingTransaction') {
                return (id: string) =>
                    access.write(async () => {
                        const transaction = await target.getTransaction(id)
                        if (transaction?.status !== 'pending') return false
                        await target.removeTransaction(id)
                        return true
                    })
            }
            if (typeof prop === 'string' && Object.hasOwn(writes, prop)) {
                return writes[prop as keyof ConfigWrites]
            }
            const value: unknown = Reflect.get(target, prop, receiver)
            const kind = Object.hasOwn(KIND, prop)
                ? KIND[prop as keyof Store]
                : undefined
            if (kind === 'unsupported') {
                return async () => {
                    throw rpcErrors.methodNotSupported()
                }
            }
            if (kind === undefined || typeof value !== 'function') return value
            // Call with the real store as `this`, so its calls to its own
            // methods skip the proxy. Otherwise a write that calls another
            // write would queue behind itself and never finish.
            const call = async (args: unknown[]): Promise<unknown> =>
                value.apply(target, args)
            if (kind === 'write') {
                return (...args: unknown[]) => access.write(() => call(args))
            }
            return async (...args: unknown[]) => {
                access.assertOpen()
                const result = await call(args)
                // Check again in case the vault locked during the read.
                access.assertOpen()
                return result
            }
        },
    }) as unknown as WalletStore
}
