// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * Taps Amulet to a party hosted on the admin participant (LocalNet/DevNet
 * only). Externally signed parties use the UI's tap button instead.
 *
 * Usage: pnpm tap-amulet -- <partyId> [amount]
 */
import { createAdminSdk } from './lib.ts'

const DEFAULT_AMOUNT = '10'

async function main() {
    // pnpm forwards a literal `--` to the script.
    const argv = process.argv.slice(2)
    const [partyId, amountArg] = argv[0] === '--' ? argv.slice(1) : argv

    if (!partyId) {
        console.error('Usage: pnpm tap-amulet -- <partyId> [amount]')
        process.exit(1)
    }

    const amount = amountArg ?? DEFAULT_AMOUNT
    if (!(Number(amount) > 0)) {
        console.error(
            `Amount must be a positive number, got ${JSON.stringify(amountArg)}.`
        )
        process.exit(1)
    }

    const admin = await createAdminSdk()
    const { updateId } = await admin.amulet.tapInternal(amount, { partyId })
    console.log(`Tapped ${amount} Amulet to ${partyId}; update ${updateId}.`)
}

main().catch((error: unknown) => {
    console.error(error)
    process.exit(1)
})
