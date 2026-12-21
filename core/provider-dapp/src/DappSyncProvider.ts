// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    type RpcTransport,
    WindowTransport,
} from '@canton-network/core-rpc-transport'
import { AbstractProvider } from '@canton-network/core-splice-provider'
import type { RequestArgs } from '@canton-network/core-types'
import SpliceWalletJSONRPCDAppAPI, {
    type RpcTypes as DappRpcTypes,
} from '@canton-network/core-wallet-dapp-rpc-client'

export class DappSyncProvider extends AbstractProvider<DappRpcTypes> {
    private client: SpliceWalletJSONRPCDAppAPI
    private unsubscribe: (() => void) | undefined

    constructor(transport?: RpcTransport) {
        super()
        const rpcTransport = transport ?? new WindowTransport(window)
        this.client = new SpliceWalletJSONRPCDAppAPI(rpcTransport)
        // CIP-103 events (txChanged, accountsChanged, statusChanged,
        // connected) arrive as wallet-pushed notifications; bridge them into
        // the AbstractProvider listener map so provider.on(event, listener)
        // delivers them as the CIP requires.
        this.unsubscribe = rpcTransport.onNotification?.((method, params) => {
            this.emit(method, params)
        })
    }

    /** Stops delivering the transport's notifications, for a provider no longer used. */
    close(): void {
        this.unsubscribe?.()
        this.unsubscribe = undefined
    }

    public async request<M extends keyof DappRpcTypes>(
        args: RequestArgs<DappRpcTypes, M>
    ): Promise<DappRpcTypes[M]['result']> {
        return await this.client.request<M>(args)
    }
}
