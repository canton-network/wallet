// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { DappSyncProvider } from '@canton-network/core-provider-dapp'

import { createExtensionLocalTransport } from '@/ui/lib/dapp/transport.ts'

import { createLedgerSession, type LedgerSession } from './session.ts'
import { createWalletSdk, type WalletSdk } from './wallet-sdk.ts'

export type { WalletSdk } from './wallet-sdk.ts'

let session: LedgerSession<WalletSdk> | undefined

/** The page's wallet SDK, on its one connection to the extension's wallet. */
export function getWalletSdk(): Promise<WalletSdk> {
    session ??= createLedgerSession({
        provider: new DappSyncProvider(createExtensionLocalTransport()),
        createSdk: createWalletSdk,
    })
    return session.sdk()
}
