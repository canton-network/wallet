// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    TrafficPurchaser,
    type TrafficPurchaser_PurchaseCredits,
} from '@canton-network/core-traffic-purchase'
import type { Numeric } from '@canton-network/core-types'

import { SDKPlugin, type SDKPluginContext } from '../../init/plugin.ts'
import type { PreparedCommand } from '../../namespace/transactions/types.ts'
import { dedupeDisclosedContracts } from '../../namespace/utils/disclosedContracts.ts'
import { assetNeededFor, sumAmounts } from './pricing.ts'
import type { PurchaseTrafficParams } from './types.ts'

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
    constructor(ctx: SDKPluginContext<'token'>) {
        super('trafficPurchase', ctx)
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
