// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { Numeric } from '@canton-network/core-types'
import { Decimal } from 'decimal.js'

/**
 * Price a traffic purchase exactly as `Tea.TrafficPurchase` does on-ledger
 * (`damljs/traffic-purchase-models/daml/Tea/TrafficPurchase.daml`).
 *
 * If specified traffic amount must be consistent with DAML model calculations.
 */

/** A Daml `Decimal` carries exactly 10 decimal places. */
const DAML_DECIMAL_PLACES = 10

/** A Daml `Decimal` is bounded at 38 significant digits. */
const DamlDecimal = Decimal.clone({
    precision: 38,
    toExpNeg: -40,
    toExpPos: 40,
})

function parseAsDamlDecimal(value: Numeric, fieldName: string): Decimal {
    if (!/^-?\d+(\.\d+)?$/.test(value)) {
        throw new Error(
            `Expected ${fieldName} to be a decimal number, got "${value}"`
        )
    }
    return new DamlDecimal(value)
}

export function assertPositiveRate(rate: Numeric): Decimal {
    const conversionRate = parseAsDamlDecimal(rate, 'conversion rate')
    if (conversionRate.lessThanOrEqualTo(0)) {
        throw new Error(
            `Expected the conversion rate to be positive, got "${rate}"`
        )
    }
    return conversionRate
}

/**
 * Calculates the asset amount needed for `traffic` bytes at `rate` bytes per unit.
 * Matches Daml's 10-decimal ceiling rounding so the payment never under-covers
 * the requested traffic.
 */
export function assetNeededFor(traffic: Numeric, rate: Numeric): Numeric {
    return parseAsDamlDecimal(traffic, 'traffic amount')
        .dividedBy(assertPositiveRate(rate))
        .toDecimalPlaces(DAML_DECIMAL_PLACES, Decimal.ROUND_CEIL)
        .toFixed()
}

/**
 * Checks that a figure is a Daml `Decimal`, and returns it as the ledger spells
 * one: plain base-10, so exponent notation is refused here rather than at the
 * participant. A figure that goes onto the ledger goes through this, so it is
 * the figure a later call compares against.
 */
export function parseAndNormalizeDamlDecimal(
    value: Numeric,
    field: string
): Numeric {
    return parseAsDamlDecimal(value, field).toFixed()
}

/** Whether a figure is a positive whole number, as a count of traffic bytes is. */
export function isPositiveWholeNumber(value: Numeric): boolean {
    return /^[1-9]\d*$/.test(value)
}

/** Sums holding amounts the way `ConversionRate_ValidateAssets` does. */
export function sumAmounts(amounts: Numeric[]): Numeric {
    return amounts
        .reduce(
            (total, amount) => total.plus(parseAsDamlDecimal(amount, 'amount')),
            new DamlDecimal(0)
        )
        .toFixed()
}

/**
 * Whether two Daml `Decimal`s are the same number.
 *
 * Compared as numbers rather than as strings, because the ledger normalises
 * what it stores to 10 decimal places: a `conversionRate` sent as `'1048576'`
 * reads back as `'1048576.0000000000'`. Comparing the two spellings would
 * reprice a rate on every call, which is the one thing converging a setup
 * exists to avoid.
 */
export function sameDecimal(first: Numeric, second: Numeric): boolean {
    return parseAsDamlDecimal(first, 'the amount').equals(
        parseAsDamlDecimal(second, 'the amount')
    )
}

/**
 * Whether a timestamp the ledger rendered is the instant a `Date` names.
 *
 * Compared as an instant rather than as a string, because the ledger drops
 * trailing zeros from the fractional seconds: an `expiresAt` sent as
 * `...:56.700Z` reads back as `...:56.7Z`.
 *
 * Anything finer than a millisecond counts as a difference. `Date.parse` drops
 * sub-millisecond digits, so a timestamp stored with microseconds would
 * otherwise compare equal to the millisecond a `Date` can name. Reporting the
 * difference costs one update, which rewrites the field at the precision this
 * SDK can express; it is stable from then on.
 */
export function sameInstant(onLedger: string, wanted: Date): boolean {
    const parsed = Date.parse(onLedger)
    if (Number.isNaN(parsed) || parsed !== wanted.getTime()) return false
    return !hasSubMillisecondPrecision(onLedger)
}

/** Whether an ISO-8601 timestamp carries a non-zero digit past the millisecond. */
function hasSubMillisecondPrecision(timestamp: string): boolean {
    const fraction = /\.(\d+)/.exec(timestamp)?.[1]
    return fraction !== undefined && /[1-9]/.test(fraction.slice(3))
}
