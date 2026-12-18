// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { Vault } from '../vault/index.ts'

/** Where a network's Amulet lives. Strings, because vault values are JSON. */
export interface AmuletSettings {
    /** The validator API, which runs the Amulet preapprovals. */
    validatorUrl?: string
    scanUrl: string
    /** The token standard registry that lists Amulet. */
    registryUrl: string
}

/** Amulet settings by network id. */
export type AmuletSettingsByNetwork = Record<string, AmuletSettings>

/** Seeds Splice LocalNet's validator and scan. */
const DEFAULT_AMULET_SETTINGS: AmuletSettingsByNetwork = {
    'canton:localnet': {
        validatorUrl: 'http://localhost:2000/api/validator',
        scanUrl: 'http://scan.localhost:4000/api/scan',
        registryUrl: 'http://scan.localhost:4000',
    },
    'canton:devnet-da': {
        validatorUrl: 'https://wallet.<PLACEHOLDER>/api/validator',
        scanUrl:
            'https://scan.sv-2.dev.global.canton.network.digitalasset.com/api/scan',
        registryUrl:
            'https://scan.sv-2.dev.global.canton.network.digitalasset.com',
    },
}

/**
 * Each network's Amulet settings. A network without them has no Amulet
 * features. Throws `VaultLockedError` while locked.
 */
export interface AmuletStore {
    forNetwork(networkId: string): Promise<AmuletSettings | undefined>
    /** Drops the network's settings, for a deleted network. */
    forget(networkId: string): Promise<void>
}

/** Keeps the settings in the vault item `amulet`. */
export function createAmuletStore(
    vault: Pick<Vault, 'defineItem'>
): AmuletStore {
    const item = vault.defineItem<AmuletSettingsByNetwork>('amulet', {
        fallback: DEFAULT_AMULET_SETTINGS,
    })
    return {
        async forNetwork(networkId) {
            return (await item.getValue())[networkId]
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
