// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { LedgerCommonSchemas } from '@canton-network/core-ledger-client-types'
import type { Numeric, PartyId } from '@canton-network/core-types'
import type {
    AccessTokenProvider,
    TokenProviderConfig,
} from '@canton-network/core-wallet-auth'

import type { URLInput } from '../../namespace/utils/url.ts'

/**
 * A ledger contract id, as the Ledger API renders it.
 *
 * An opaque string whose exact format is the ledger's business -- currently a
 * hex blob such as `00a1b2...`. Left unbranded (rather than `ContractId<T>`
 * from `@daml/types`) so a caller can pass the string the ledger handed it
 * without a cast, which is how every other contract-id parameter in the SDK
 * behaves.
 */
export type ContractIdString = string

/**
 * Specifies how much traffic to buy:
 * - `trafficAmount`: buy that many bytes and return any change; requires a rate.
 * - Omitted: spend the holdings named in `inputUtxos` in full; the rate is not
 *   needed.
 */
export type PurchaseTrafficAmount =
    | {
          /**
           * Bytes to buy, as a Daml `Int`: a base-10 integer string with no
           * exponent or decimal point, e.g. `'2097152'`. Traffic is counted in
           * whole bytes, and the model's `requestedTrafficAmount` is an `Int`.
           */
          trafficAmount: Numeric
          /**
           * The rate to buy at: the `conversionRate` field of the
           * `ConversionRate` contract named by `conversionRateCid`, in traffic
           * bytes per unit of the payment asset. A Daml `Decimal`, e.g.
           * `'1048576'` for 1 MiB per unit. Must be positive.
           *
           * Named as the model names it, and distinct from `conversionRateCid`:
           * this is the figure, that is the contract.
           *
           * The ledger prices the purchase from the contract, but the cost has
           * to be worked out before the registry is asked about the transfer --
           * so the caller states the rate it believes it is buying at. A rate
           * repriced since makes the ledger reject the purchase, as repricing
           * archives the contract. The ledger does not compare this figure with
           * the contract's: it charges at the contract's rate, up to the value
           * of the holdings spent.
           */
          conversionRate: Numeric
      }
    | {
          trafficAmount?: never
          /**
           * Ignored: spending in full needs no rate. Accepted so the result of
           * `getPaymasterTerms` can be spread in as it is.
           */
          conversionRate?: Numeric | undefined
          /**
           * The holdings to spend in full. Required here so a purchase never
           * spends holdings the caller did not pick.
           */
          inputUtxos: ContractIdString[]
      }

/** What `purchaseTraffic` takes. */
export type PurchaseTrafficParams = {
    /**
     * The party paying, whose key signs the submission. Owns every holding
     * spent, and is the sender of the settling transfer.
     */
    purchaser: PartyId
    /**
     * Contract id of the paymaster's
     * `#traffic-purchase-models:Tea.TrafficPurchase:TrafficPurchaser`, the
     * contract whose `TrafficPurchaser_PurchaseCredits` choice this exercises.
     * Must travel in `disclosedContracts`.
     */
    trafficPurchaserCid: ContractIdString
    /**
     * Contract id of the `#traffic-purchase-models:Tea.TrafficPurchase:ConversionRate`
     * to buy at. Must be for `instrumentId`, and must travel in
     * `disclosedContracts`.
     *
     * The *figure* it prices at is `conversionRate`; this is the contract.
     */
    conversionRateCid: ContractIdString
    /**
     * The party payments go to, as the `TrafficPurchaser` names it.
     *
     * Stated rather than read off the contract: the buyer is not a stakeholder
     * on it, and the registry has to be asked about a transfer to a *specific*
     * receiver before anything is submitted. The ledger pays the receiver the
     * contract names and does not compare it with this one; whether a mismatch
     * is rejected depends on the registry.
     */
    paymasterReceiver: PartyId
    /**
     * The instrument to pay with, by its token-standard instrument id -- the
     * registry's own symbol for it, e.g. `'Amulet'`, **not** a contract id and
     * not the `{ admin, id }` pair. It is looked up against the registries the
     * SDK's token namespace was extended with, which is where the admin party
     * comes from.
     */
    instrumentId: string
    /** Base URL of the registry's off-ledger API, e.g. scan's. */
    registryUrl: URLInput
    /**
     * The TEA account to credit.
     *
     * Need not correspond to `purchaser`: a wallet provider may buy on a user's
     * behalf. At most 255 characters and made of non-empty `/`-separated
     * segments, which the model re-validates. As of Canton 3.5 this is a party id
     * (`hint::fingerprint`), which is why `topUpTraffic` and `getTraffic` take
     * the same value; Canton intends to decouple the two, so it is a plain
     * string here, not a `PartyId`.
     */
    targetAccount: string
    /**
     * Contract ids of the `Splice.Api.Token.HoldingV1:Holding` contracts to
     * spend. Must be owned by `purchaser` and of `instrumentId`.
     *
     * With `trafficAmount` and no `inputUtxos`, enough of the purchaser's
     * unlocked holdings are selected to cover the cost. Without
     * `trafficAmount`, the named holdings are spent in full. Named `inputUtxos`
     * for consistency with `token.transfer.create`.
     */
    inputUtxos?: ContractIdString[]
    /** The deadline the registry must settle by. Ten minutes out when left out. */
    executeBefore?: Date
    /**
     * The paymaster's `TrafficPurchaser` and `ConversionRate` as disclosures.
     *
     * Both are signed by the paymaster alone, so a submission naming them has to
     * carry them; only a party that can read them can produce the blobs, which
     * makes producing these the paymaster's job rather than the buyer's.
     */
    disclosedContracts?: LedgerCommonSchemas['DisclosedContract'][]
} & PurchaseTrafficAmount

/** What `getPaymasterTerms` takes. */
export type GetPaymasterTermsParams = {
    /**
     * Base URL of the paymaster's traffic-purchase off-ledger API, e.g.
     * `https://paymaster.example`.
     */
    paymasterApiUrl: URLInput
    /** As in {@link PurchaseTrafficParams}. */
    instrumentId: string
    /** As in {@link PurchaseTrafficParams}. */
    registryUrl: URLInput
}

/**
 * A paymaster's terms for buying traffic with one instrument, as its off-ledger
 * API serves them. Spread into `purchaseTraffic`'s params.
 */
export type PaymasterTerms = {
    trafficPurchaserCid: ContractIdString
    conversionRateCid: ContractIdString
    paymasterReceiver: PartyId
    /** Traffic bytes per unit of the instrument. */
    conversionRate: Numeric
    /** When the rate stops being accepted. Never, when absent. */
    expiresAt?: string | undefined
    /** The most traffic one purchase at this rate may buy. No limit, when absent. */
    maxTrafficPerPurchase?: Numeric | undefined
    /** The `TrafficPurchaser` and `ConversionRate` disclosures. */
    disclosedContracts: LedgerCommonSchemas['DisclosedContract'][]
}

/** Hands out the bearer token for a paymaster API, which need not be a JWT. */
export type PaymasterTokenProvider = Pick<AccessTokenProvider, 'getAccessToken'>

/** What `TrafficPurchasePlugin.configure` takes. */
export type TrafficPurchasePluginConfig = {
    /**
     * Paymasters whose off-ledger API needs credentials, by the
     * `paymasterApiUrl` passed to `getPaymasterTerms`. Requests to any other
     * paymaster carry none, so a token only goes to the URL it is listed for.
     *
     * `auth` is a token provider config, whose tokens must be JWTs, or any
     * object with `getAccessToken()`, for a paymaster that takes opaque tokens
     * such as an API key.
     */
    paymasters?: {
        apiUrl: URLInput
        auth: TokenProviderConfig | PaymasterTokenProvider
    }[]
}
