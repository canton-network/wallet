// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { TokenClient } from '@canton-network/core-wallet-ui-components/react/token'
import { createProxyService } from '@webext-core/proxy-service'

import type { TokenService } from '@/background/token/service.ts'
import { TOKEN_RPC_KEY } from '@/shared/service-keys.ts'
import { getWalletSdk } from '@/ui/lib/ledger/index.ts'

type Holdings<V extends 'v1' | 'v2'> = TokenClient['token'][V]['utxos']

/** The token API of the extension pages. */
export type ExtensionTokenClient = TokenService & {
    token: { v1: { utxos: Holdings<'v1'> }; v2: { utxos: Holdings<'v2'> } }
}

let client: ExtensionTokenClient | undefined

/**
 * Holdings are read through the page's wallet SDK, on the extension's own
 * dApp provider. The rest still comes from the background.
 */
export function getTokenClient(): ExtensionTokenClient {
    client ??= createTokenClient(
        createProxyService<TokenService>(TOKEN_RPC_KEY)
    )
    return client
}

// The proxy has no own keys to spread, so each branch is named.
function createTokenClient({
    token,
    amulet,
}: TokenService): ExtensionTokenClient {
    return {
        token: {
            instruments: () => token.instruments(),
            registries: token.registries,
            transfer: token.transfer,
            allocation: token.allocation,
            history: token.history,
            v1: {
                transfer: token.v1.transfer,
                allocation: token.v1.allocation,
                utxos: {
                    list: async (params) =>
                        (await getWalletSdk()).token.v1.utxos.list(params),
                },
            },
            v2: {
                transfer: token.v2.transfer,
                utxos: {
                    list: async (params) =>
                        (await getWalletSdk()).token.v2.utxos.list(params),
                },
            },
        },
        amulet,
    }
}
