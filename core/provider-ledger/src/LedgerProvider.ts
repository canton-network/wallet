// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    type GetEndpoint,
    LedgerClient,
    type PatchEndpoint,
    type PostEndpoint,
} from '@canton-network/core-ledger-client'
import type {
    LedgerApiCallParams,
    LedgerApiResultFor,
    LedgerTypes,
} from '@canton-network/core-ledger-client-types'
import { AbstractProvider } from '@canton-network/core-splice-provider'
import type { RequestArgs } from '@canton-network/core-types'
import type { AccessTokenProvider } from '@canton-network/core-wallet-auth'

export interface AbstractLedgerProvider {
    /** Infers the endpoint, and with it the result, from the params. */
    request<const P extends LedgerApiCallParams>(args: {
        method: 'ledgerApi'
        params: P
    }): Promise<LedgerApiResultFor<P>>
    request<L extends LedgerTypes>(
        args: RequestArgs<L, 'ledgerApi'>
    ): Promise<L['ledgerApi']['result']>
}

export class LedgerProvider extends AbstractProvider<LedgerTypes> {
    private client: LedgerClient

    constructor({
        baseUrl,
        accessTokenProvider,
    }: {
        baseUrl: string | URL
        accessTokenProvider: AccessTokenProvider
    }) {
        super()
        this.client = new LedgerClient({
            baseUrl: typeof baseUrl === 'string' ? new URL(baseUrl) : baseUrl,
            accessTokenProvider,
        })
    }

    /**
     * Calls the Ledger API. The result is typed by the endpoint the params
     * name:
     *
     * const user = await provider.request({
     *     method: 'ledgerApi',
     *     params: { requestMethod: 'get', resource: '/v2/authenticated-user' },
     * })
     * //    ^ type = `GetV2AuthenticatedUser['ledgerApi']['result']`
     *
     * Naming the operation type, as in `provider.request<Ops.PostV2Parties>(...)`,
     * still works.
     */
    public async request<const P extends LedgerApiCallParams>(args: {
        method: 'ledgerApi'
        params: P
    }): Promise<LedgerApiResultFor<P>>
    public async request<L extends LedgerTypes>(
        args: RequestArgs<L, 'ledgerApi'>
    ): Promise<L['ledgerApi']['result']>
    public async request<L extends LedgerTypes>(
        args: RequestArgs<L, 'ledgerApi'>
    ): Promise<L['ledgerApi']['result']> {
        if (args.method === 'ledgerApi' && 'params' in args) {
            switch (args.params.requestMethod) {
                case 'get': {
                    const params = this.getLedgerParams(args.params)

                    return await this.client.getWithRetry(
                        args.params.resource as GetEndpoint, // TODO: casting is currently required due to generic typing constraints
                        undefined,
                        params
                    )
                }
                case 'post': {
                    const params = this.getLedgerParams(args.params)
                    const body = 'body' in args.params ? args.params.body : {}

                    const headers =
                        'headers' in args.params
                            ? args.params.headers
                            : { 'Content-Type': 'application/json' }

                    const additionalOptions =
                        headers['Content-Type'] === 'application/octet-stream'
                            ? {
                                  bodySerializer: (b: unknown) => b as BodyInit,
                                  headers,
                              }
                            : { headers }

                    return await this.client.postWithRetry(
                        args.params.resource as PostEndpoint, // TODO: casting is currently required due to generic typing constraints
                        body as never, // TODO: need to fix client typing
                        undefined,
                        params,
                        additionalOptions as never
                    )
                }
                case 'patch': {
                    const params = this.getLedgerParams(args.params)
                    const body = 'body' in args.params ? args.params.body : {}

                    return await this.client.patchWithRetry(
                        args.params.resource as PatchEndpoint, // TODO: casting is currently required due to generic typing constraints
                        body as never, // TODO: need to fix client typing
                        undefined,
                        params
                    )
                }
                // TODO: generalize LedgerClient to support any HTTP method
                case 'delete': {
                    throw new Error(
                        `Unsupported request method: ${args.params.requestMethod}`
                    )
                }
            }
        } else {
            throw new Error(`Unsupported method: ${args.method}`)
        }
    }
    private getLedgerParams(params: object): {
        path?: Record<string, string>
        query?: Record<string, string>
    } {
        const extracted = {}

        if ('path' in params) {
            Object.assign(extracted, { path: params.path })
        }

        if ('query' in params) {
            Object.assign(extracted, { query: params.query })
        }

        return extracted
    }
}
