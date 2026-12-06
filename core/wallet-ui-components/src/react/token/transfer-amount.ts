// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { Decimal } from 'decimal.js'

import { toDecimalOrNull } from './decimal.ts'

// What a Daml decimal accepts: no sign, exponent, other base or separator.
const PLAIN_DECIMAL = /^\d+(\.\d+)?$/

/** Amulet's decimals, which the DevNet tap takes. */
const AMULET_DECIMALS = 10

/** Why `amount` isn't a positive decimal with at most `decimals` decimals. */
function amountError(amount: string, decimals: number): string | undefined {
    if (amount === '') return 'Amount is required'
    if (!PLAIN_DECIMAL.test(amount)) {
        return 'Amount must be digits, with an optional decimal point'
    }
    const requested = new Decimal(amount)
    if (requested.isZero()) {
        return 'Amount must be a positive number'
    }
    if (requested.decimalPlaces() > decimals) {
        return `Amount can have at most ${decimals} decimals`
    }
    return undefined
}

/** Why `amount` can't be tapped, or undefined when it can. */
export function tapAmountError(amount: string): string | undefined {
    return amountError(amount, AMULET_DECIMALS)
}

/**
 * Why `amount` can't be sent from a balance of `available` of an instrument
 * with `decimals` decimals, or undefined when it can.
 */
export function transferAmountError(
    amount: string,
    { available, decimals }: { available: string; decimals: number }
): string | undefined {
    const error = amountError(amount, decimals)
    if (error) return error
    const requested = new Decimal(amount)
    const balance = toDecimalOrNull(available)
    if (!balance || requested.gt(balance)) {
        return `Amount exceeds available balance of ${available}`
    }
    return undefined
}
