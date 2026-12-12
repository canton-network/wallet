// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { HttpTransport } from '@canton-network/core-rpc-transport'
import { AbstractProvider } from '@canton-network/core-splice-provider'
import {
    isSpliceMessageEvent,
    type RequestArgs,
    WalletEvent,
} from '@canton-network/core-types'
import SpliceWalletJSONRPCRemoteDAppAPI, {
    type RpcTypes as DappAsyncRpcTypes,
    type Session,
} from '@canton-network/core-wallet-dapp-remote-rpc-client'

import {
    type ResolveStreamCredential,
    subscribeGatewaySSE,
} from './gateway-sse.ts'

export type DappAsyncProviderOptions = {
    /**
     * Called before every event stream open, including reconnects. Its result
     * is sent as the `token` query parameter instead of the session token.
     */
    resolveStreamCredential?: ResolveStreamCredential
}

export class DappAsyncProvider extends AbstractProvider<DappAsyncRpcTypes> {
    private sessionToken?: string
    private url: URL
    private client: SpliceWalletJSONRPCRemoteDAppAPI
    private status?: Session | undefined
    private readonly resolveStreamCredential:
        | ResolveStreamCredential
        | undefined
    private readonly sseForwarder = (event: string, args: unknown[]) => {
        this.emit(event, ...args)
    }

    private createClient(
        sessionToken?: string
    ): SpliceWalletJSONRPCRemoteDAppAPI {
        const transport = new HttpTransport(this.url, sessionToken)
        return new SpliceWalletJSONRPCRemoteDAppAPI(transport)
    }

    private openSSE(url: URL, token: string): void {
        subscribeGatewaySSE(
            url,
            token,
            this.sseForwarder,
            this.resolveStreamCredential
        )
    }

    constructor(
        url: URL | string,
        sessionToken?: string,
        options: DappAsyncProviderOptions = {}
    ) {
        super()
        this.url = typeof url === 'string' ? new URL(url) : url
        this.resolveStreamCredential = options.resolveStreamCredential

        if (sessionToken) {
            this.sessionToken = sessionToken
            this.openSSE(this.url, sessionToken)
        }

        this.client = this.createClient(sessionToken)

        // Listen for the auth success event sent from the WK UI popup to the SDK running in the parent window.
        window.addEventListener('message', async (event) => {
            if (!isSpliceMessageEvent(event)) return

            if (
                event.data.type === WalletEvent.SPLICE_WALLET_IDP_AUTH_SUCCESS
            ) {
                this.sessionToken = event.data.token
                this.client = this.createClient(this.sessionToken)
                this.openSSE(this.url, event.data.token)

                // We requery the status explicitly here, as it's not guaranteed that the socket will be open & authenticated
                // before the `statusChanged` event is fired from the `addSession` RPC call. The dappApi.StatusResult and
                // dappApi.StatusEvent are mapped manually to avoid dependency.
                this.request({ method: 'status' })
                    .then((status) => {
                        //for some reason comparing the objects directly dosent work as intended
                        if (
                            // TODO this is not ideal as it's possible for same object to have different keys order after stringify
                            JSON.stringify(status.session) !==
                            JSON.stringify(this.status)
                        ) {
                            this.emit('statusChanged', status)
                            this.status = status.session
                        }
                    })
                    .catch((err) => {
                        console.error(
                            'Error requesting status after auth:',
                            err
                        )
                    })
            }
        })
    }

    public async request<M extends keyof DappAsyncRpcTypes>(
        args: RequestArgs<DappAsyncRpcTypes, M>
    ): Promise<DappAsyncRpcTypes[M]['result']> {
        return await this.client.request<M>(args)
    }
}
