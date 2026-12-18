// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * Credits a traffic account directly, without a purchase.
 *
 * Usage: pnpm topup -- <accountId> [trafficAmount]
 */
import { createAdminSdk, TRAFFIC_PER_AMULET } from './lib.ts'

async function main() {
    // pnpm forwards a literal `--` to the script.
    const argv = process.argv.slice(2)
    const [accountId, trafficAmountArg] =
        argv[0] === '--' ? argv.slice(1) : argv

    if (!accountId) {
        console.error('Usage: pnpm topup -- <accountId> [trafficAmount]')
        process.exit(1)
    }

    const balanceDelta = Number(trafficAmountArg ?? TRAFFIC_PER_AMULET)
    if (!Number.isInteger(balanceDelta)) {
        console.error(
            `Traffic amount must be a whole number, got ${JSON.stringify(trafficAmountArg)}.`
        )
        process.exit(1)
    }

    const admin = await createAdminSdk()
    const account = await admin.traffic.topUpTraffic({
        accountId,
        balanceDelta,
        deduplicationId: `manual-topup-${Date.now()}`,
    })
    console.log(
        `Credited ${balanceDelta} to ${accountId}; balance is now ${account.balance}`
    )
}

main().catch((error: unknown) => {
    console.error(error)
    process.exit(1)
})
