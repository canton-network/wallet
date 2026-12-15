// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { SigningDriverStore } from '@canton-network/core-signing-lib'
import type { AuthAware, Idp } from '@canton-network/core-wallet-auth'
import type { Network, Store } from '@canton-network/core-wallet-store'

import type { AuthContextStore } from '../auth-context.ts'
import type { Vault } from '../vault/index.ts'
import { createVaultSigningStore } from './signing-store.ts'

export { createWalletStore } from './wallet-store.ts'

/** The wallet store, with the extension's own writes. */
export interface ExtensionStore extends Store {
    /**
     * Deletes the transaction if it is still pending, within one write, so
     * no other write can sign it in between. Resolves whether it did.
     */
    removePendingTransaction(id: string): Promise<boolean>

    // The networks and IdPs are the same for every user, so unlike the
    // Store methods these writes work while nobody is signed in.
    /**
     * Adds the network, or replaces the one with its ID. Rejects a network
     * that refers to an IdP that doesn't exist.
     */
    saveNetwork(network: Network): Promise<void>
    deleteNetwork(networkId: string): Promise<void>
    /** Adds the IdP, or replaces the one with its ID. */
    saveIdp(idp: Idp): Promise<void>
    /** Rejects an IdP that a network refers to. */
    deleteIdp(idpId: string): Promise<void>
}

export type WalletStore = ExtensionStore & AuthAware<ExtensionStore>

/** The wallet store, scoped to the signed-in user (if any). */
export async function loadAuthedStore(
    store: WalletStore,
    authContext: AuthContextStore
): Promise<ExtensionStore> {
    return store.withAuthContext(await authContext.load())
}

export function createSigningStore(
    vault: Pick<Vault, 'defineItem'>
): SigningDriverStore {
    // Signing keys are stored for this browser profile and remain available
    // when the user logs out or signs in again.
    return createVaultSigningStore(vault)
}
