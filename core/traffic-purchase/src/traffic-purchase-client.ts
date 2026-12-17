// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { AccessTokenProvider } from '@canton-network/core-wallet-auth'
import { getLogger } from '@logtape/logtape'
import createClient, { type Client } from 'openapi-fetch'

import type {
    components,
    paths,
} from './generated-clients/traffic-purchase-v1/traffic-purchase-v1.ts'

/** The paymaster's purchaser contract, with the disclosures a purchase needs. */
export type TrafficPurchaserWithDisclosures =
    components['schemas']['TrafficPurchaserWithDisclosures']

/** One live rate, its terms, and the disclosures a purchase at it needs. */
export type ConversionRateWithDisclosures =
    components['schemas']['ConversionRateWithDisclosures']

/** A contract to disclose, as the Ledger API takes it. */
export type TrafficPurchaseDisclosedContract =
    components['schemas']['DisclosedContract']

/** The instrument a rate prices, as the Daml model keys it. */
export type TrafficPurchaseInstrumentId = components['schemas']['InstrumentId']

/** An error response from a paymaster's traffic-purchase API. The response body is the `cause`. */
export class TrafficPurchaseApiError extends Error {
    constructor(
        readonly status: number,
        message: string,
        body?: unknown
    ) {
        super(message, { cause: body })
        this.name = 'TrafficPurchaseApiError'
    }
}

/**
 * The off-ledger API provided by a traffic paymaster.
 *
 * It provides two reads about the paymaster's own contracts: the `TrafficPurchaser` used in a
 * purchase and the `ConversionRate` used to price it. Each read includes the disclosures required
 * for submission. Because the paymaster is the sole signatory of both templates, buyers cannot
 * create these disclosures themselves.
 */
export class TrafficPurchaseClient {
    private readonly client: Client<paths>
    private readonly logger = getLogger([
        'core',
        'traffic-purchase',
        'TrafficPurchaseClient',
    ])

    /** Without an `accessTokenProvider`, requests carry no `Authorization` header. */
    constructor(
        public url: string,
        private readonly accessTokenProvider?: AccessTokenProvider
    ) {
        this.logger.debug('TrafficPurchaseClient initialized', { url })
        this.client = createClient<paths>({
            baseUrl: url,
            fetch: async (url: RequestInfo, options: RequestInit = {}) => {
                const accessToken =
                    await this.accessTokenProvider?.getAccessToken()

                const headers = new Headers(options.headers)
                if (accessToken) {
                    headers.set('Authorization', `Bearer ${accessToken}`)
                }
                headers.set('Content-Type', 'application/json')

                return fetch(url, { ...options, headers })
            },
        })
    }

    /** The `TrafficPurchaser` this paymaster sells through. */
    public async getTrafficPurchaser(): Promise<TrafficPurchaserWithDisclosures> {
        const path = '/registry/traffic-purchase/v1/traffic-purchaser'
        const resp = await this.client.GET(path)
        this.logger.debug('GET {path}', { path, response: resp })
        return this.getResponseData(path, resp)
    }

    /**
     * The conversion rate this paymaster sells traffic for one instrument.
     */
    public async getConversionRate(
        instrumentId: TrafficPurchaseInstrumentId
    ): Promise<ConversionRateWithDisclosures> {
        const path =
            '/registry/traffic-purchase/v1/conversion-rates/{instrumentId}'
        const params = {
            path: { instrumentId: instrumentId.id },
            query: { admin: instrumentId.admin },
        }
        const resp = await this.client.GET(path, { params })
        this.logger.debug('GET {path}', { path, params, response: resp })
        return this.getResponseData(path, resp)
    }

    private getResponseData<T>(
        path: string,
        resp: { data?: T; error?: unknown; response: Response }
    ): T {
        if (resp.data === undefined) {
            throw new TrafficPurchaseApiError(
                resp.response.status,
                `The traffic paymaster at ${this.url} answered ${resp.response.status} for GET ${path}.`,
                resp.error
            )
        }
        return resp.data
    }
}
