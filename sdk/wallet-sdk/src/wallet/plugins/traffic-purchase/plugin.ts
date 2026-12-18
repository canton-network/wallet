// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    TrafficPurchaseApiError,
    TrafficPurchaseClient,
    TrafficPurchaser,
    type TrafficPurchaser_PurchaseCredits,
} from '@canton-network/core-traffic-purchase'
import type { Numeric } from '@canton-network/core-types'
import { AuthTokenProvider } from '@canton-network/core-wallet-auth'

import { SDKPlugin, type SDKPluginContext } from '../../init/plugin.ts'
import type { PreparedCommand } from '../../namespace/transactions/types.ts'
import { dedupeDisclosedContracts } from '../../namespace/utils/disclosedContracts.ts'
import { ParsedURL } from '../../namespace/utils/url.ts'
import { assetNeededFor, sumAmounts } from './pricing.ts'
import type {
    GetPaymasterTermsParams,
    PaymasterTerms,
    PaymasterTokenProvider,
    PurchaseTrafficParams,
    TrafficPurchasePluginConfig,
} from './types.ts'

/** Allowed delay of execute after prepare operation */
const DEFAULT_EXECUTE_BEFORE_MS = 10 * 60 * 1000

type HoldingCids = TrafficPurchaser_PurchaseCredits['holdingCids']

type ConversionRateCid = TrafficPurchaser_PurchaseCredits['conversionRateCid']

type TransferFactoryCid = TrafficPurchaser_PurchaseCredits['transferFactoryCid']

/**
 * Buys traffic from a paymaster on-ledger, paying with token-standard holdings.
 *
 * A plugin rather than a namespace: it needs the paymaster's
 * `traffic-purchase-models` DAR vetted on the participant. It pays through the
 * SDK's token namespace, so register it on an SDK extended with `token`:
 * `sdk.registerPlugins([TrafficPurchasePlugin])`.
 */
export class TrafficPurchasePlugin extends SDKPlugin<
    'trafficPurchase',
    'token'
> {
    /** Token providers for paymaster APIs, by normalised `paymasterApiUrl`. */
    private readonly paymasterAuth: Map<string, PaymasterTokenProvider>

    constructor(
        ctx: SDKPluginContext<'token'>,
        config: TrafficPurchasePluginConfig = {}
    ) {
        super('trafficPurchase', ctx)
        this.paymasterAuth = new Map(
            (config.paymasters ?? []).map(({ apiUrl, auth }) => [
                new ParsedURL(ctx, apiUrl).href,
                'getAccessToken' in auth ? auth : new AuthTokenProvider(auth),
            ])
        )
    }

    /**
     * The plugin with credentials for paymaster APIs that need them:
     * `sdk.registerPlugins([TrafficPurchasePlugin.configure({ paymasters })])`.
     */
    static configure(
        config: TrafficPurchasePluginConfig
    ): typeof TrafficPurchasePlugin {
        return class extends TrafficPurchasePlugin {
            constructor(ctx: SDKPluginContext<'token'>) {
                super(ctx, config)
            }
        }
    }

    /**
     * Builds the exercise that buys traffic from a paymaster, paying with
     * token-standard holdings, at the ledger conversion rate.
     */
    public async purchaseTraffic(
        params: PurchaseTrafficParams
    ): Promise<PreparedCommand<'ExerciseCommand'>> {
        const executeBefore =
            params.executeBefore ??
            new Date(Date.now() + DEFAULT_EXECUTE_BEFORE_MS)

        const { inputUtxos, assetAmount } = await this.priceThePurchase(params)

        this.ctx.logger.debug(
            {
                purchaser: params.purchaser,
                targetAccount: params.targetAccount,
                assetAmount,
                trafficAmount: params.trafficAmount,
            },
            'Pricing a traffic purchase'
        )

        // The registry prices the same transfer `TrafficPurchaser_PurchaseCredits`
        // makes: no memo, as the model's `emptyMetadata`.
        const factory = await this.ctx.namespace.token.v1.transfer.factory({
            sender: params.purchaser,
            recipient: params.paymasterReceiver,
            amount: assetAmount,
            instrumentId: params.instrumentId,
            registryUrl: params.registryUrl,
            ...(inputUtxos && { inputUtxos }),
            expirationDate: executeBefore,
        })

        if (factory.transferKind === 'offer') {
            this.ctx.error.throw({
                message:
                    `The registry at ${params.registryUrl} would settle this payment as an offer ` +
                    'rather than a transfer, so it would not be paid in one step and the ' +
                    'purchase would be rejected. The receiver ' +
                    `${params.paymasterReceiver} needs to pre-approve direct transfers of ` +
                    `${params.instrumentId}.`,
                type: 'BadRequest',
            })
        }

        const conversionRateCid = params.conversionRateCid as ConversionRateCid

        const choiceArgument: TrafficPurchaser_PurchaseCredits = {
            purchaser: params.purchaser,
            // A plain account id: the model takes `Text` and re-validates it
            // (at most 255 characters, non-empty `/`-separated segments).
            targetAccount: params.targetAccount,
            conversionRateCid,
            holdingCids: factory.transfer.inputHoldingCids as HoldingCids,
            transferFactoryCid: factory.factoryId as TransferFactoryCid,
            // A Daml `Optional` is the value itself, or null for `None`;
            // `None` is what tells the choice to spend the holdings in full.
            requestedTrafficAmount: params.trafficAmount ?? null,
            executeBefore: executeBefore.toISOString(),
            transferExtraArgs: {
                context: factory.context,
                meta: { values: {} },
            },
        }

        return [
            {
                ExerciseCommand: {
                    templateId: TrafficPurchaser.templateId,
                    contractId: params.trafficPurchaserCid,
                    choice: TrafficPurchaser.TrafficPurchaser_PurchaseCredits
                        .choiceName,
                    choiceArgument,
                },
            },
            // The paymaster's set and the registry's choice context overlap in
            // practice -- both can name the same instrument configuration --
            // and the participant rejects a contract disclosed twice.
            dedupeDisclosedContracts([
                ...(params.disclosedContracts ?? []),
                ...factory.disclosedContracts,
            ]),
        ]
    }

    /**
     * Reads a paymaster's terms for buying traffic with `instrumentId` from its
     * off-ledger API, ready to spread into `purchaseTraffic`'s params.
     *
     * @throws {SDKError} `NotFound` if the paymaster does not sell traffic for
     * the instrument. `Unauthenticated`, `Unauthorized` or `Unexpected` if the
     * paymaster API fails, or serves a rate for another instrument.
     */
    public async getPaymasterTerms(
        params: GetPaymasterTermsParams
    ): Promise<PaymasterTerms> {
        const paymasterApiUrl = new ParsedURL(this.ctx, params.paymasterApiUrl)
            .href
        const paymasterApi = new TrafficPurchaseClient(
            paymasterApiUrl,
            this.paymasterAuth.get(paymasterApiUrl)
        )

        // The purchaser endpoint says nothing about the instrument, so it does
        // not have to wait for the registry.
        const [instrument, purchaser] = await Promise.all([
            this.ctx.namespace.token.find(
                params.instrumentId,
                params.registryUrl
            ),
            this.withPaymasterErrorHandling({
                read: () => paymasterApi.getTrafficPurchaser(),
                notFoundMessage: `The paymaster at ${paymasterApi.url} is not set up to sell traffic: it has no TrafficPurchaser.`,
            }),
        ])
        // A rate is keyed by the instrument's `{ admin, id }`, and the admin is
        // what the token registry says it is.
        const instrumentId = { admin: instrument.admin, id: instrument.id }
        const rate = await this.withPaymasterErrorHandling({
            read: () => paymasterApi.getConversionRate(instrumentId),
            notFoundMessage: `The paymaster at ${paymasterApi.url} does not sell traffic for ${instrumentId.id} administered by ${instrumentId.admin}.`,
        })

        if (
            rate.instrumentId.admin !== instrumentId.admin ||
            rate.instrumentId.id !== instrumentId.id
        ) {
            // Pricing at another instrument's rate would overpay.
            this.ctx.error.throw({
                message: `The paymaster at ${paymasterApi.url} served a rate for ${rate.instrumentId.id} (admin ${rate.instrumentId.admin}), not for ${instrumentId.id} (admin ${instrumentId.admin}).`,
                type: 'Unexpected',
            })
        }

        if (
            rate.expiresAt !== undefined &&
            Date.parse(rate.expiresAt) <= Date.now()
        ) {
            this.ctx.logger.warn(
                {
                    conversionRateCid: rate.conversionRateId,
                    expiresAt: rate.expiresAt,
                },
                'The paymaster served an expired conversion rate; the ledger will reject a purchase at it'
            )
        }

        return {
            trafficPurchaserCid: purchaser.trafficPurchaserId,
            conversionRateCid: rate.conversionRateId,
            paymasterReceiver: purchaser.paymasterReceiver,
            conversionRate: rate.conversionRate,
            expiresAt: rate.expiresAt,
            maxTrafficPerPurchase: rate.maxTrafficPerPurchase,
            disclosedContracts: dedupeDisclosedContracts([
                ...purchaser.disclosedContracts,
                ...rate.disclosedContracts,
            ]),
        }
    }

    /**
     * Runs a read against a paymaster and reports any failure as an `SDKError`.
     *
     * The HTTP status determines the error type. A failure without a status,
     * such as an unreachable host, is reported as `Unexpected`.
     *
     * @returns The result of the read.
     * @throws {SDKError} `NotFound` for a 404, `Unauthenticated` for a 401,
     * `Unauthorized` for a 403, and `Unexpected` for anything else.
     */
    private async withPaymasterErrorHandling<T>(options: {
        read: () => Promise<T>
        notFoundMessage: string
    }): Promise<T> {
        const { read, notFoundMessage } = options
        try {
            return await read()
        } catch (originalError) {
            const status =
                originalError instanceof TrafficPurchaseApiError
                    ? originalError.status
                    : null

            if (status === 404) {
                return this.ctx.error.throw({
                    message: notFoundMessage,
                    type: 'NotFound',
                    originalError,
                })
            }

            return this.ctx.error.throw({
                message:
                    originalError instanceof Error
                        ? originalError.message
                        : String(originalError),
                type:
                    status === 401
                        ? 'Unauthenticated'
                        : status === 403
                          ? 'Unauthorized'
                          : 'Unexpected',
                originalError,
            })
        }
    }

    private withErrorHandling<T>(compute: () => T): T {
        try {
            return compute()
        } catch (originalError) {
            return this.ctx.error.throw({
                message:
                    originalError instanceof Error
                        ? originalError.message
                        : String(originalError),
                type: 'BadRequest',
                originalError,
            })
        }
    }

    /**
     * The cost of the purchase, and the holdings to pay with when the caller
     * picks them. With a `trafficAmount` and no `inputUtxos`, the token
     * namespace selects the holdings.
     */
    private async priceThePurchase(
        params: PurchaseTrafficParams
    ): Promise<{ inputUtxos?: string[]; assetAmount: Numeric }> {
        if (params.trafficAmount !== undefined) {
            const { trafficAmount, conversionRate } = params

            if (!/^[1-9]\d*$/.test(trafficAmount)) {
                this.ctx.error.throw({
                    message: `trafficAmount must be a positive whole number of bytes, got "${trafficAmount}".`,
                    type: 'BadRequest',
                })
            }

            return {
                ...(params.inputUtxos && { inputUtxos: params.inputUtxos }),
                assetAmount: this.withErrorHandling(() =>
                    assetNeededFor(trafficAmount, conversionRate)
                ),
            }
        }

        const requested = params.inputUtxos ?? []
        if (requested.length === 0) {
            this.ctx.error.throw({
                message:
                    'Spending holdings in full needs inputUtxos: name the holdings ' +
                    'to spend, or pass a trafficAmount.',
                type: 'BadRequest',
            })
        }

        // Locked holdings are left out. `ConversionRate_ValidateAssets` accepts
        // a lock that has expired, but only the ledger knows the time that is
        // judged against. Holdings of another instrument or owner would make
        // the model reject the whole purchase, so they are left out too.
        const { admin } = await this.ctx.namespace.token.find(
            params.instrumentId,
            params.registryUrl
        )
        const spendable = (
            await this.ctx.namespace.token.v1.utxos.list({
                partyId: params.purchaser,
            })
        ).filter(
            (holding) =>
                requested.includes(holding.contractId) &&
                holding.interfaceViewValue.owner === params.purchaser &&
                holding.interfaceViewValue.instrumentId.id ===
                    params.instrumentId &&
                holding.interfaceViewValue.instrumentId.admin === admin
        )
        if (spendable.length === 0) {
            this.ctx.error.throw({
                message:
                    `None of the holdings named in inputUtxos are spendable ${params.instrumentId} ` +
                    `holdings owned by ${params.purchaser}.`,
                type: 'NotFound',
            })
        }

        return {
            inputUtxos: spendable.map((holding) => holding.contractId),
            assetAmount: this.withErrorHandling(() =>
                sumAmounts(
                    spendable.map(
                        (holding) => holding.interfaceViewValue.amount
                    )
                )
            ),
        }
    }
}
