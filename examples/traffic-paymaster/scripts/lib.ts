// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    AuthTokenProvider,
    type TokenProviderConfig,
} from '@canton-network/core-wallet-auth'
import {
    LedgerProvider,
    SDK,
    TrafficPurchasePlugin,
    localNetStaticConfig,
} from '@canton-network/wallet-sdk'

/** Traffic sold per Amulet. */
export const TRAFFIC_PER_AMULET = '1048576'

/** Self-signed auth for `userId`. Works only against LocalNet's `unsafe-jwt-hmac-256` participants. */
export function localNetAuth(userId: string): TokenProviderConfig {
    return {
        method: 'self_signed',
        issuer: 'unsafe-auth',
        credentials: {
            clientId: userId,
            clientSecret: 'unsafe',
            audience: 'https://canton.network.global',
            scope: '',
        },
    }
}

/**
 * A traffic-enabled LocalNet connects the participant to several synchronizers,
 * so the SDK has to be told which one to use. The id's suffix changes every
 * run, hence the prefix match.
 */
function selectGlobalSynchronizer(
    synchronizers: readonly { synchronizerId: string }[]
): string {
    const global = synchronizers.find((s) =>
        s.synchronizerId.startsWith('global-domain::')
    )
    if (global === undefined) {
        throw new Error(
            `No global-domain synchronizer connected. Connected: ${synchronizers
                .map((s) => s.synchronizerId)
                .join(', ')}`
        )
    }
    return global.synchronizerId
}

/** An SDK acting as the app-user participant's ledger API user. */
export async function createAdminSdk() {
    const auth = localNetAuth(localNetStaticConfig.LOCALNET_USER_ID)
    const sdk = await SDK.create({
        auth,
        synchronizerId: selectGlobalSynchronizer,
        ledgerClientUrl: localNetStaticConfig.LOCALNET_APP_USER_LEDGER_URL,
        amulet: {
            validatorUrl: localNetStaticConfig.LOCALNET_APP_VALIDATOR_URL,
            scanApiUrl: localNetStaticConfig.LOCALNET_SCAN_API_URL,
            registryUrl: localNetStaticConfig.LOCALNET_REGISTRY_API_URL,
            auth,
        },
        asset: {
            registries: [localNetStaticConfig.LOCALNET_REGISTRY_API_URL],
            auth,
        },
        token: {
            registries: [localNetStaticConfig.LOCALNET_REGISTRY_API_URL],
            auth,
        },
        traffic: {},
    })
    return sdk.registerPlugins([TrafficPurchasePlugin])
}

export type AdminSdk = Awaited<ReturnType<typeof createAdminSdk>>

/** Ledger API access as the app-user, which hosts the paymaster. */
export function createPaymasterLedger(): LedgerProvider {
    return new LedgerProvider({
        baseUrl: localNetStaticConfig.LOCALNET_APP_USER_LEDGER_URL,
        accessTokenProvider: new AuthTokenProvider(
            localNetAuth(localNetStaticConfig.LOCALNET_USER_ID)
        ),
    })
}
