// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * A reference paymaster server for `api-specs/traffic-purchase/v1`.
 *
 * Serves the two reads a buyer makes before a purchase (`traffic-purchaser` and
 * `conversion-rates/{id}`), answered from the paymaster's ledger state with the
 * disclosures only the paymaster can produce. Test- and demo-grade: one
 * paymaster, no caching, no authentication.
 */
import { createServer, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

import {
    EventFilterBySetup,
    type LedgerCommonSchemas,
} from '@canton-network/core-ledger-client-types'
import type {
    AbstractLedgerProvider,
    Ops,
} from '@canton-network/core-provider-ledger'
import type { PartyId } from '@canton-network/core-types'

import type {
    ConversionRateWithDisclosures,
    TrafficPurchaseDisclosedContract,
    TrafficPurchaserWithDisclosures,
} from '../traffic-purchase-client.ts'

export const PAYMASTER_API_BASE_PATH = '/registry/traffic-purchase/v1'
const RATES_PATH = `${PAYMASTER_API_BASE_PATH}/conversion-rates/`
/** Not part of the spec; served only when `readTrafficBalance` is given. */
export const TRAFFIC_BALANCE_PATH = `${PAYMASTER_API_BASE_PATH}/traffic/`

/** The paymaster's live setup, as `TrafficPurchasePlugin.readTrafficSetup` returns it. */
export type PaymasterTrafficSetup = {
    trafficPurchasers: {
        contractId: string
        paymasterReceiver?: PartyId | undefined
    }[]
    conversionRates: (Pick<
        ConversionRateWithDisclosures,
        'instrumentId' | 'conversionRate'
    > & {
        contractId: string
        expiresAt?: string | undefined
        maxTrafficPerPurchase?: string | undefined
    })[]
}

export type TrafficPaymasterApiOptions = {
    /** Usually the wallet SDK's `sdk.trafficPurchase`. */
    traffic: {
        readTrafficSetup(paymaster: PartyId): Promise<PaymasterTrafficSetup>
    }
    /** Reads contracts as the paymaster, to build disclosures. */
    ledger: AbstractLedgerProvider
    paymaster: PartyId
    /** Serves `GET {TRAFFIC_BALANCE_PATH}{accountId}` as `{ balance }`. */
    readTrafficBalance?: ((accountId: string) => Promise<number>) | undefined
    /** Adds permissive CORS headers, for a browser dApp on another origin. */
    cors?: boolean | undefined
    /** Defaults to an ephemeral port. */
    port?: number | undefined
    /** Called with every failed request. Response bodies hide 5xx details. */
    onError?: ((target: string, error: unknown) => void) | undefined
}

class ApiError extends Error {
    constructor(
        readonly status: number,
        message: string
    ) {
        super(message)
    }
}

export class TrafficPaymasterApi {
    /** Base URL to pass as `getPaymasterTerms`'s `paymasterApiUrl`. */
    public readonly url: string

    private constructor(
        private readonly options: TrafficPaymasterApiOptions,
        private readonly server: Server
    ) {
        this.server.on('request', (request, response) => {
            if (options.cors) {
                response.setHeader('Access-Control-Allow-Origin', '*')
                response.setHeader(
                    'Access-Control-Allow-Methods',
                    'GET, OPTIONS'
                )
                response.setHeader(
                    'Access-Control-Allow-Headers',
                    'Content-Type'
                )
                if (request.method === 'OPTIONS') {
                    response.writeHead(204)
                    response.end()
                    return
                }
            }
            void this.answer(request.url ?? '', response)
        })
        this.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    }

    /** Listens on loopback only. */
    static async start(
        options: TrafficPaymasterApiOptions
    ): Promise<TrafficPaymasterApi> {
        const server = createServer()
        await new Promise<void>((resolve) =>
            server.listen(options.port ?? 0, '127.0.0.1', resolve)
        )
        return new TrafficPaymasterApi(options, server)
    }

    async stop(): Promise<void> {
        // Keep-alive client sockets would otherwise hold `close` open until they time out.
        this.server.closeAllConnections()
        await new Promise<void>((resolve) => this.server.close(() => resolve()))
    }

    private get paymaster(): PartyId {
        return this.options.paymaster
    }

    private async answer(
        target: string,
        response: ServerResponse
    ): Promise<void> {
        try {
            send(response, 200, await this.route(new URL(target, this.url)))
        } catch (error) {
            this.options.onError?.(target, error)
            const status = error instanceof ApiError ? error.status : 500
            send(response, status, {
                error:
                    error instanceof ApiError && status < 500
                        ? error.message
                        : 'Internal Server Error',
            })
        }
    }

    private async route(url: URL): Promise<unknown> {
        if (url.pathname === `${PAYMASTER_API_BASE_PATH}/traffic-purchaser`) {
            return this.trafficPurchaser()
        }
        if (url.pathname.startsWith(RATES_PATH)) {
            const admin = url.searchParams.get('admin')
            if (admin === null) {
                throw new ApiError(400, 'admin query param is required')
            }
            return this.conversionRate(
                decodeURIComponent(url.pathname.slice(RATES_PATH.length)),
                admin
            )
        }
        const { readTrafficBalance } = this.options
        if (
            readTrafficBalance !== undefined &&
            url.pathname.startsWith(TRAFFIC_BALANCE_PATH)
        ) {
            const accountId = decodeURIComponent(
                url.pathname.slice(TRAFFIC_BALANCE_PATH.length)
            )
            return { balance: await readTrafficBalance(accountId) }
        }
        throw new ApiError(
            404,
            `No traffic-purchase endpoint at ${url.pathname}`
        )
    }

    private async trafficPurchaser(): Promise<TrafficPurchaserWithDisclosures> {
        const { trafficPurchasers } =
            await this.options.traffic.readTrafficSetup(this.paymaster)
        const purchaser = this.theOnly(trafficPurchasers, 'TrafficPurchaser')
        if (purchaser.paymasterReceiver === undefined) {
            throw new ApiError(
                500,
                `TrafficPurchaser ${purchaser.contractId} has no readable receiver`
            )
        }
        return {
            trafficPurchaserId: purchaser.contractId,
            paymaster: this.paymaster,
            paymasterReceiver: purchaser.paymasterReceiver,
            disclosedContracts: await this.disclose(purchaser.contractId),
        }
    }

    private async conversionRate(
        id: string,
        admin: string
    ): Promise<ConversionRateWithDisclosures> {
        const { conversionRates } = await this.options.traffic.readTrafficSetup(
            this.paymaster
        )
        const rate = this.theOnly(
            conversionRates.filter(
                (candidate) =>
                    candidate.instrumentId.id === id &&
                    candidate.instrumentId.admin === admin
            ),
            `ConversionRate for ${id}/${admin}`
        )
        return {
            conversionRateId: rate.contractId,
            instrumentId: rate.instrumentId,
            conversionRate: rate.conversionRate,
            ...(rate.expiresAt === undefined
                ? {}
                : { expiresAt: rate.expiresAt }),
            ...(rate.maxTrafficPerPurchase === undefined
                ? {}
                : { maxTrafficPerPurchase: rate.maxTrafficPerPurchase }),
            disclosedContracts: await this.disclose(rate.contractId),
        }
    }

    private async disclose(
        contractId: string
    ): Promise<TrafficPurchaseDisclosedContract[]> {
        const events =
            await this.options.ledger.request<Ops.PostV2EventsEventsByContractId>(
                {
                    method: 'ledgerApi',
                    params: {
                        resource: '/v2/events/events-by-contract-id',
                        requestMethod: 'post',
                        body: {
                            contractId,
                            eventFormat: EventFilterBySetup({
                                templateIds: [],
                                includeWildcard: true,
                                partyId: this.paymaster,
                                verbose: false,
                            }) as Ops.PostV2EventsEventsByContractId['ledgerApi']['params']['body']['eventFormat'],
                        },
                    },
                }
            )

        const created = events.created?.createdEvent
        if (created === undefined) {
            throw new ApiError(404, `No contract ${contractId} to disclose`)
        }
        return [
            served({
                ...created,
                synchronizerId: events.created?.synchronizerId,
            }),
        ]
    }

    private theOnly<T>(found: T[], what: string): T {
        const [first, ...rest] = found
        if (first === undefined) {
            throw new ApiError(404, `${this.paymaster} has no ${what}`)
        }
        if (rest.length > 0) {
            throw new ApiError(500, `${this.paymaster} has several ${what}`)
        }
        return first
    }
}

function served(
    contract: LedgerCommonSchemas['CreatedEvent'] & {
        synchronizerId?: string | undefined
    }
): TrafficPurchaseDisclosedContract {
    const { templateId, contractId, createdEventBlob, synchronizerId } =
        contract
    if (
        templateId === undefined ||
        contractId === undefined ||
        createdEventBlob === undefined ||
        createdEventBlob === '' ||
        synchronizerId === undefined
    ) {
        throw new ApiError(
            500,
            `Disclosure for ${contractId ?? 'a contract'} is missing fields`
        )
    }
    return { templateId, contractId, createdEventBlob, synchronizerId }
}

function send(response: ServerResponse, status: number, body: unknown): void {
    response.writeHead(status, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify(body))
}
