// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type {
    LedgerCommonSchemas,
    WrappedCommand,
} from '@canton-network/core-ledger-client-types'
import type { InstrumentId } from '@canton-network/core-token-standard'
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

/**
 * A rate to sell traffic at. One per instrument the paymaster takes as payment.
 *
 * This is the *whole* intended terms of the rate, not a patch over what is
 * already on the ledger: `setup` converges a rate onto exactly what a spec
 * says. So leaving `expiresAt` out of a repeat call sets it to `None` -- it does
 * not keep the expiry a previous call gave. It is the one way a caller can undo
 * configuration by writing less.
 */
export type ConversionRateSpec = {
    /**
     * The token-standard instrument accepted as payment, as the Daml model
     * names it: the registry that administers it, and its id there.
     *
     * Stated as the pair rather than as a registry symbol -- unlike
     * `PurchaseTrafficParams['instrumentId']` -- so `setup` needs no token
     * registry.
     */
    instrumentId: InstrumentId
    /**
     * Traffic bytes per unit of the payment asset, as a Daml `Decimal`: a
     * base-10 string with no exponent, e.g. `'1048576'` for 1 MiB per unit.
     * Must be positive, which the model's `ensure` clause also requires.
     */
    conversionRate: Numeric
    /**
     * When the rate stops being usable. Open-ended when left out.
     *
     * Worth setting: buyers cache the disclosure for this contract, so without
     * an expiry a stale cached rate stays exercisable until someone archives it.
     */
    expiresAt?: Date
    /**
     * Ceiling on a single purchase: a positive whole number of bytes, as the
     * model's `Optional Int`. Unbounded when left out.
     *
     * Bounds the damage from a misplaced decimal point in `conversionRate`.
     */
    maxTrafficPerPurchase?: Numeric
}

/** What `setup` takes. */
export type SetupTrafficParams = {
    /**
     * The party selling traffic, and sole signatory of both templates. Must
     * already exist -- allocate one with `sdk.party.internal.allocate` and
     * grant rights with `sdk.user.rights.grant`, which are an operator's steps
     * rather than this method's.
     */
    paymaster: PartyId
    /**
     * The party payments are transferred to.
     *
     * Applied when a purchaser is created, where it defaults to `paymaster`,
     * and *checked* when one already exists: `TrafficPurchaser` has no choice
     * that moves it, so a purchaser paying somewhere else is reported rather
     * than quietly kept. Left out means no opinion, and an existing purchaser's
     * receiver is adopted whatever it is.
     */
    paymasterReceiver?: PartyId
    /**
     * The `TrafficPurchaser` to sell through, when the paymaster's own cannot be
     * told apart.
     *
     * Not needed in the ordinary case: the paymaster's purchaser is discovered
     * and reused. It is the way out of a paymaster that already carries two of
     * them, and the way to pin the one a buyer's cached disclosure already
     * names. Checked against the ledger: a contract that is not an active
     * purchaser of this paymaster is refused rather than sold through.
     */
    trafficPurchaser?: ContractIdString
    /**
     * What the paymaster accepts as payment, and at what rate.
     *
     * Each spec is the whole intended terms of its rate, not a patch. Instruments
     * that no spec names are not touched at all -- convergence is scoped to the
     * instruments a call names, so a partial call can never withdraw an
     * instrument from sale.
     */
    conversionRates: ConversionRateSpec[]
}

/** What a setup would do to one contract. */
export type SetupStatus = 'created' | 'updated' | 'unchanged'

/** One `ConversionRate`, and what the plan does to it. */
export type TrafficSetupRate = {
    instrumentId: InstrumentId
    status: SetupStatus
    /**
     * Known up front only for a rate left alone. A created or repriced one has
     * no contract id until the caller's own transaction commits, since both
     * produce a fresh contract -- `ConversionRate_Update` archives the old one.
     */
    contractId?: ContractIdString
}

/**
 * What `setup` worked out the ledger needs, and the commands that get it there.
 *
 * Nothing has been submitted: the paymaster signs for itself, so the caller
 * drives either `sdk.ledger.internal.submit({ commands, actAs: [paymaster] })`
 * for a participant-hosted paymaster, or
 * `sdk.ledger.prepare({ partyId: paymaster, commands: [command] }).sign(key).execute(...)`
 * once per command for an external one: interactive submission takes one
 * command per transaction.
 */
export type TrafficSetupPlan = {
    /** The paymaster the contracts are signed by. */
    paymaster: PartyId
    /**
     * Everything to submit, in one transaction where the paymaster is
     * participant-hosted.
     *
     * Creates and exercises come back in one list on purpose, so such a setup
     * takes effect whole or not at all: a purchaser with no rate sells nothing,
     * and a rate with no purchaser cannot be bought at. An external paymaster
     * submits them one by one, and calls `setup` again if one fails. Empty
     * when the ledger already says what the params ask for, which is the point
     * of converging rather than an edge case.
     */
    commands: WrappedCommand<'CreateCommand' | 'ExerciseCommand'>[]
    /**
     * The `TrafficPurchaser` a purchase exercises `TrafficPurchaser_PurchaseCredits`
     * on. `contractId` is present only when an existing one is reused, and
     * `status` is never `'updated'`: the template has no choice that changes it.
     * Once the commands are submitted, `readTrafficSetup` returns the ids of
     * what they created.
     */
    trafficPurchaser: {
        contractId?: ContractIdString
        status: SetupStatus
    }
    /** One entry per rate, in the order they were asked for. */
    conversionRates: TrafficSetupRate[]
    /**
     * The paymaster's contracts as disclosures, for a buyer's `purchaseTraffic`.
     * Submitting the plan needs none of them: the paymaster is a stakeholder of
     * its own contracts.
     *
     * Only covers the contracts this plan leaves alone -- a created or repriced
     * one has no contract id yet. Calling `setup` again once the commands are
     * submitted plans nothing and discloses them all.
     */
    disclosedContracts: LedgerCommonSchemas['DisclosedContract'][]
}

/**
 * A `ConversionRate` that is live on the ledger, with its terms as the ledger
 * renders them.
 *
 * The figures stay in the ledger's own spelling -- decimals normalised to 10
 * places, the timestamp as an ISO-8601 string with trailing fractional zeros
 * dropped -- because reinterpreting them here would lose the very thing a
 * comparison against a `ConversionRateSpec` has to account for.
 */
export type ActiveConversionRate = {
    contractId: ContractIdString
    instrumentId: InstrumentId
    /** Traffic bytes per unit, e.g. `'1048576.0000000000'`. */
    conversionRate: Numeric
    /** Absent for Daml `None`, which is an open-ended rate. */
    expiresAt?: string
    /** Absent for Daml `None`, which is an unbounded purchase. */
    maxTrafficPerPurchase?: Numeric
}

/**
 * A `TrafficPurchaser` that is live on the ledger.
 *
 * `paymasterReceiver` is absent when the arguments could not be read: a
 * purchaser whose receiver cannot be decoded still exists, and still has to
 * count as the paymaster's one purchaser.
 */
export type ActiveTrafficPurchaser = {
    contractId: ContractIdString
    paymasterReceiver?: PartyId
}

/** A paymaster's setup as it stands on the ledger. */
export type ActiveTrafficSetup = {
    trafficPurchasers: ActiveTrafficPurchaser[]
    conversionRates: ActiveConversionRate[]
}
