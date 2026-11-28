// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { normalizeRegistryUrl } from '@canton-network/core-wallet-ui-components/react/token'

import type { Vault } from '../vault/index.ts'

/** Registry URLs by network id. Strings, because vault values are JSON. */
export type Registries = Record<string, string[]>

/** Seeds the scan registry of Splice LocalNet. */
const DEFAULT_REGISTRIES: Registries = {
    'canton:localnet': ['http://scan.localhost:4000'],
}

/**
 * The token standard registries the wallet SDK reads from, per network.
 * Every method throws `VaultLockedError` while locked. The writes take any
 * spelling of a URL and store it normalised; they throw on an invalid one.
 */
export interface RegistryStore {
    /** An empty list when the network has none. */
    forNetwork(networkId: string): Promise<string[]>
    /** Adds `url` unless the network has it already. */
    add(networkId: string, url: string): Promise<void>
    remove(networkId: string, url: string): Promise<void>
    /** Adds the network's default registries it lacks, and keeps the others. */
    restoreDefaults(networkId: string): Promise<void>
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
        async add(networkId, url) {
            const normalized = normalizeRegistryUrl(url)
            return edit(networkId, (urls) => withUrls(urls, [normalized]))
        },
        async remove(networkId, url) {
            const normalized = normalizeRegistryUrl(url)
            return edit(networkId, (urls) =>
                urls.filter((candidate) => candidate !== normalized)
            )
        },
        restoreDefaults(networkId) {
            return edit(networkId, (urls) =>
                withUrls(urls, DEFAULT_REGISTRIES[networkId] ?? [])
            )
        },
    }
}
