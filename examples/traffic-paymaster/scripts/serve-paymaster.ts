// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * Serves the off-ledger API of the paymaster `pnpm initialize` set up, until
 * Ctrl+C. Writes the server's URL to `.env.local` for the UI.
 */
import { TrafficPaymasterApi } from '@canton-network/core-traffic-purchase/paymaster'

import { requireEnvVar, writeEnvVar } from './env-file.ts'
import { createAdminSdk, createPaymasterLedger } from './lib.ts'

async function main() {
    const paymaster = await requireEnvVar('VITE_PAYMASTER_PARTY_ID')
    const admin = await createAdminSdk()

    const paymasterApi = await TrafficPaymasterApi.start({
        traffic: admin.trafficPurchase,
        ledger: createPaymasterLedger(),
        paymaster,
        cors: true,
        readTrafficBalance: async (accountId) =>
            (await admin.traffic.getTraffic(accountId)).balance,
        onError: (target, error) =>
            console.error('Request to %s failed:', target, error),
    })
    await writeEnvVar('VITE_PAYMASTER_API_URL', paymasterApi.url)

    console.log(`Paymaster API for ${paymaster} serving at ${paymasterApi.url}`)
    console.log('Leave this running. Ctrl+C to stop.')

    process.on('SIGINT', () => {
        void paymasterApi.stop().then(() => process.exit(0))
    })
    await new Promise(() => undefined)
}

main().catch((error: unknown) => {
    console.error(error)
    process.exit(1)
})
