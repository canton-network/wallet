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

import { preferGlobalSynchronizer } from '@/shared/synchronizer.ts'

/** The wallet SDK with its `token` namespace. */
export type TokenSdk = SDKInterface<'token'>

/** What the SDK is built for. */
export interface TokenSdkConfig {
    network: Network
    accessToken: string
    registries: string[]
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

/** Builds the wallet SDK for a network and user. */
export async function createTokenSdk({
    network,
    accessToken,
    registries,
}: TokenSdkConfig): Promise<TokenSdk> {
    const ledgerProvider = createLedgerProvider({ network, accessToken })
    // The type arguments say the provider speaks the ledger API, where the
    // default is the dApp API, and that `token` is configured.
    return SDK.create<LedgerTypes, SDKOptions<'token'>>({
        ledgerProvider,
        synchronizerId: network.synchronizerId ?? preferGlobalSynchronizer,
        token: {
            registries,
            auth: { method: 'static', token: accessToken },
            // Registries are public. Without 'none' the SDK falls back to
            // `auth` and sends the user's ledger token to every registry URL.
            registryAuth: 'none',
        },
    })
}
