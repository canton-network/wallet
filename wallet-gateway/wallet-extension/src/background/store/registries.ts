// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { Vault } from '../vault/index.ts'

/** Registry URLs by network id. Strings, because vault values are JSON. */
export type Registries = Record<string, string[]>

/** Seeds the scan registry of Splice LocalNet. */
const DEFAULT_REGISTRIES: Registries = {
    'canton:localnet': ['http://scan.localhost:4000'],
}

export function defaultRegistryUrls(networkId: string): readonly string[] {
    return DEFAULT_REGISTRIES[networkId] ?? []
}

/**
 * The token standard registries the wallet SDK reads from, per network.
 * Every method throws `VaultLockedError` while locked. The writes save and
 * remove the exact URL they are given: callers normalise it.
 */
export interface RegistryStore {
    /** An empty list when the network has none. */
    forNetwork(networkId: string): Promise<string[]>
    /** Adds `url` unless the network has it already. */
    add(networkId: string, url: string): Promise<void>
    remove(networkId: string, url: string): Promise<void>
    /** Adds the network's default registries it lacks, and keeps the others. */
    restoreDefaults(networkId: string): Promise<void>
    /** Drops the network's list, for a deleted network. */
    forget(networkId: string): Promise<void>
}

/** Keeps the registry URLs in the vault item `registries`. */
export function createRegistryStore(
    vault: Pick<Vault, 'defineItem'>
): RegistryStore {
    const item = vault.defineItem<Registries>('registries', {
        fallback: DEFAULT_REGISTRIES,
    })

    // In the vault's queue, so that two writes at once can't save one
    // without the other's change.
    async function edit(
        networkId: string,
        change: (urls: string[]) => string[]
    ): Promise<void> {
        await item.update((registries) => ({
            ...registries,
            [networkId]: change(registries[networkId] ?? []),
        }))
    }

    const withUrls = (urls: string[], added: readonly string[]) => [
        ...urls,
        ...added.filter((url) => !urls.includes(url)),
    ]

    return {
        async forNetwork(networkId) {
            return (await item.getValue())[networkId] ?? []
        },
        add(networkId, url) {
            return edit(networkId, (urls) => withUrls(urls, [url]))
        },
        remove(networkId, url) {
            return edit(networkId, (urls) =>
                urls.filter((candidate) => candidate !== url)
            )
        },
        restoreDefaults(networkId) {
            return edit(networkId, (urls) =>
                withUrls(urls, defaultRegistryUrls(networkId))
            )
        },
        async forget(networkId) {
            await item.update((all) =>
                Object.fromEntries(
                    Object.entries(all).filter(([id]) => id !== networkId)
                )
            )
        },
    }
}
