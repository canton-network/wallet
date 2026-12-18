// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * Sets up a paymaster on LocalNet: allocates the party, prices traffic for
 * Amulet, pre-approves the party to receive Amulet, and writes its party id to
 * `.env.local`.
 */
import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { packageId } from '@canton-network/core-traffic-purchase'
import { localNetStaticConfig } from '@canton-network/wallet-sdk'

import { writeEnvVar } from './env-file.ts'
import { TRAFFIC_PER_AMULET, createAdminSdk } from './lib.ts'

async function trafficPurchaseDarPath(): Promise<string> {
    const darPath = path.join(
        path.dirname(fileURLToPath(import.meta.url)),
        '../../../damljs/traffic-purchase-models/.daml/dist/traffic-purchase-models-1.0.0.dar'
    )
    try {
        await fs.access(darPath)
    } catch {
        throw new Error(
            `Missing ${darPath}. Run "pnpm generate:traffic-purchase" from the repo root first.`
        )
    }
    return darPath
}

async function main() {
    const admin = await createAdminSdk()

    console.log('Uploading the traffic-purchase-models DAR...')
    const darBytes = await fs.readFile(await trafficPurchaseDarPath())
    await admin.ledger.dar.upload(darBytes, packageId)

    const amuletAsset = await admin.asset.find(
        'Amulet',
        localNetStaticConfig.LOCALNET_REGISTRY_API_URL
    )
    const amulet = { admin: amuletAsset.admin, id: amuletAsset.id }

    const paymaster = await admin.party.internal.allocate({
        partyHint: `traffic_paymaster_${randomUUID().slice(0, 8)}`,
    })
    console.log(`Paymaster party: ${paymaster}`)

    const setup = await admin.trafficPurchase.setup({
        paymaster,
        conversionRates: [
            { instrumentId: amulet, conversionRate: TRAFFIC_PER_AMULET },
        ],
    })
    if (setup.commands.length > 0) {
        await admin.ledger.internal.submit({
            commands: setup.commands,
            actAs: [paymaster],
        })
    }
    console.log(`Selling ${TRAFFIC_PER_AMULET} traffic per Amulet`)

    const preapprovalCommand = await admin.amulet.preapproval.command.create({
        parties: { receiver: paymaster },
    })
    await admin.ledger.internal.submit({
        commands: [preapprovalCommand],
        actAs: [paymaster],
    })
    await admin.amulet.preapproval.fetchStatus(paymaster)
    console.log('Paymaster preapproved to receive Amulet')

    await writeEnvVar('VITE_PAYMASTER_PARTY_ID', paymaster)
    console.log('Wrote VITE_PAYMASTER_PARTY_ID to .env.local')
    console.log(
        'Done. Next: `pnpm serve-paymaster`, then `pnpm scan-topup`, then `pnpm dev`.'
    )
}

main().catch((error: unknown) => {
    console.error(error)
    process.exit(1)
})
