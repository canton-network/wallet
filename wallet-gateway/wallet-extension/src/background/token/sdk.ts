// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { LedgerTypes } from '@canton-network/core-ledger-client-types'
import { AuthTokenProvider } from '@canton-network/core-wallet-auth'
import type { Network } from '@canton-network/core-wallet-store'
import {
    LedgerProvider,
    SDK,
    type SDKInterface,
    type SDKOptions,
} from '@canton-network/wallet-sdk'

import type { AmuletSettings } from '../store/amulet.ts'

/** The wallet SDK with its `token` namespace. */
export type TokenSdk = SDKInterface<'token'>

/** The wallet SDK with its `amulet` namespace. */
export type AmuletSdk = SDKInterface<'amulet'>

/** What the SDK is built for. */
export interface TokenSdkConfig {
    network: Network
    accessToken: string
    registries: string[]
}

/** What the Amulet SDK is built for: a network with Amulet settings. */
export interface AmuletSdkConfig {
    network: Network
    accessToken: string
    amulet: AmuletSettings
}

/** The network's ledger API, called with the user's token. */
export function createLedgerProvider({
    network,
    accessToken,
}: Pick<TokenSdkConfig, 'network' | 'accessToken'>): LedgerProvider {
    return new LedgerProvider({
        baseUrl: network.ledgerApi.baseUrl,
        accessTokenProvider: AuthTokenProvider.fromToken(accessToken),
    })
}

// Without a default the SDK throws when the participant is connected to
// several synchronizers, as LocalNet's are. Pick as
// LedgerClient.getSynchronizerId() does: `global`, else the first.
const synchronizerOf = (network: Network): SDKOptions['synchronizerId'] =>
    network.synchronizerId ??
    ((synchronizers) =>
        (
            synchronizers.find((s) => s.synchronizerAlias === 'global') ??
            synchronizers[0]!
        ).synchronizerId)

/** Builds the wallet SDK for a network and user. */
export async function createTokenSdk({
    network,
    accessToken,
    registries,
}: TokenSdkConfig): Promise<TokenSdk> {
    // The type arguments say the provider speaks the ledger API, where the
    // default is the dApp API, and that `token` is configured.
    return SDK.create<LedgerTypes, SDKOptions<'token'>>({
        ledgerProvider: createLedgerProvider({ network, accessToken }),
        synchronizerId: synchronizerOf(network),
        token: {
            registries,
            auth: { method: 'static', token: accessToken },
            // Registries are public. Without 'none' the SDK falls back to
            // `auth` and sends the user's ledger token to every registry URL.
            registryAuth: 'none',
        },
    })
}

/**
 * Builds the wallet SDK with Amulet for a network that has Amulet settings.
 * Apart from `createTokenSdk`, because it asks the validator for its party
 * first.
 */
export async function createAmuletSdk({
    network,
    accessToken,
    amulet,
}: AmuletSdkConfig): Promise<AmuletSdk> {
    return SDK.create<LedgerTypes, SDKOptions<'amulet'>>({
        ledgerProvider: createLedgerProvider({ network, accessToken }),
        synchronizerId: synchronizerOf(network),
        amulet: {
            ...(amulet.validatorUrl && { validatorUrl: amulet.validatorUrl }),
            scanApiUrl: amulet.scanUrl,
            registryUrl: amulet.registryUrl,
            auth: { method: 'static', token: accessToken },
            // As for `token`: the registry gets no ledger token.
            registryAuth: 'none',
        },
    })
}
