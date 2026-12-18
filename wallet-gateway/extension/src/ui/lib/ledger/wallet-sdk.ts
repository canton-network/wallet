// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { DappSyncProvider } from '@canton-network/core-provider-dapp'
import { SDK, type SDKInterface } from '@canton-network/wallet-sdk'

import { preferGlobalSynchronizer } from '@/shared/synchronizer.ts'

/**
 * The wallet SDK on the page's dApp provider: its ledger calls go to the
 * background as the extension's own dApp requests.
 */
export function createWalletSdk(
    ledgerProvider: DappSyncProvider,
    accessToken: string
): Promise<WalletSdk> {
    return SDK.create({
        ledgerProvider,
        synchronizerId: preferGlobalSynchronizer,
        token: {
            // Holdings don't need any. The instruments still come from the
            // background's TokenService, which has the registries.
            registries: [],
            auth: { method: 'static', token: accessToken },
            registryAuth: 'none',
        },
    })
}

/** The wallet SDK with its `token` namespace. */
export type WalletSdk = SDKInterface<'token'>
