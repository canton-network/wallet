// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * The `Tea.TrafficPurchase` model, as `dpm codegen-js` renders it.
 *
 * Entities are re-exported by name so each keeps both its payload type and its
 * template companion (template id and choice names).
 */
export {
    ConversionRate,
    TrafficPurchaser,
} from '@daml.js/traffic-purchase-models-1.0.0/lib/Tea/TrafficPurchase/module.js'

export type {
    ConversionRate_Update,
    ConversionRate_ValidateAssets,
    ConversionRateInterface,
    PaymentAsset,
    TrafficPurchasedResult,
    TrafficPurchaser_PurchaseCredits,
    TrafficPurchaserInterface,
    ValidatedAssets,
} from '@daml.js/traffic-purchase-models-1.0.0/lib/Tea/TrafficPurchase/module.js'

/**
 * The credit interface `TrafficPurchaser` implements. The account a purchase
 * credits is a plain `string`; the model validates it when the choice runs.
 */
export type {
    TrafficCreditReporter_PublishCredit,
    TrafficCreditReporterView,
} from '@daml.js/canton-api-traffic-credit-v1-1.0.0/lib/Canton/Api/Traffic/CreditV1/module.js'

/** Package id of the DAR these bindings were generated from. */
export { packageId } from '@daml.js/traffic-purchase-models-1.0.0'

/**
 * The paymaster's off-ledger API: the client, and the wire types it speaks.
 */
export * from './traffic-purchase-client.ts'

/** The generated OpenAPI types, by spec version. */
export type * as OffLedger from './generated-clients/index.ts'
