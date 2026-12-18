// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import * as dappSdk from '@canton-network/dapp-sdk'
import {
    SDK,
    TrafficPurchasePlugin,
    localNetStaticConfig,
} from '@canton-network/wallet-sdk'
import { useEffect, useState } from 'react'

/**
 * A wallet SDK over the dApp SDK's connected provider, so ledger requests go
 * through the wallet gateway. A separate function so that `WalletSdk` is
 * inferred with the extended namespaces.
 */
async function buildWalletSdk(sessionToken: string) {
    const provider = dappSdk.getConnectedProvider()
    if (!provider) {
        throw new Error('Dapp provider is not available')
    }

    const auth = { method: 'static' as const, token: sessionToken }
    const registries = [localNetStaticConfig.LOCALNET_REGISTRY_API_URL]

    const sdk = await SDK.create({
        ledgerProvider: provider as never,
        amulet: {
            scanApiUrl: localNetStaticConfig.LOCALNET_SCAN_API_URL,
            registryUrl: localNetStaticConfig.LOCALNET_REGISTRY_API_URL,
            auth,
        },
        asset: { registries, auth },
        token: { registries, auth },
    })
    // The example's paymaster API takes no credentials, so no `configure`.
    return sdk.registerPlugins([TrafficPurchasePlugin])
}

export type WalletSdk = Awaited<ReturnType<typeof buildWalletSdk>>

export function useWalletSdk(connected: boolean, sessionToken?: string) {
    const [sdk, setSdk] = useState<WalletSdk>()

    useEffect(() => {
        if (!connected || !sessionToken) return

        buildWalletSdk(sessionToken)
            .then(setSdk)
            .catch((error: unknown) => {
                console.error('Failed to build the wallet SDK', error)
                setSdk(undefined)
            })
        return () => setSdk(undefined)
    }, [connected, sessionToken])

    return sdk
}
