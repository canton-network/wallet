// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { LedgerProvider } from '@canton-network/core-provider-ledger'
import { packageId } from '@canton-network/core-traffic-purchase'
import { TrafficPaymasterApi } from '@canton-network/core-traffic-purchase/paymaster'
import { AuthTokenProvider } from '@canton-network/core-wallet-auth'
import { describe, expect, it } from 'vitest'

import { localNetStaticConfig } from '../../../config.ts'
import type { TrafficAccountNamespace } from '../../namespace/traffic/namespace.ts'
import type { TrafficAccount } from '../../namespace/traffic/types.ts'
import { SDK } from '../../sdk.ts'
import { TrafficPurchasePlugin } from './plugin.ts'
import { localNetAuth } from './test-support/localnet-auth.ts'
import {
    trafficPaymasterKeys,
    trafficPaymasterPartyHint,
    trafficPaymasterPartyId,
} from './test-support/traffic-paymaster-identity.ts'

/**
 * The full round trip a wallet provider sets `traffic` up for, against a real
 * splice LocalNet (`pnpm run start:localnet` from the repo root; it needs to be
 * running with the traffic-enforcement config `scripts/src/start-localnet.ts`
 * adds for the app-user participant, and `pnpm generate:traffic-purchase` run
 * once so the model's DAR and bindings exist on disk):
 *
 *  1. `trafficPurchase.setup` converges a paymaster onto selling traffic for
 *     Amulet.
 *  2. `trafficPurchase.getPaymasterTerms` reads the paymaster's terms off its
 *     API, and `trafficPurchase.purchaseTraffic` buys traffic for a user
 *     account, paid for by an external party signing for itself.
 *  3. The participant's built-in TEA picks up the
 *     `TrafficCreditReporter_PublishCredit` exercise the purchase makes and
 *     credits the account itself -- it trusts this paymaster because
 *     `start-localnet` lists it under `top-up.paymasters`.
 *  4. `traffic.getTraffic` reads the balance back to confirm the credit landed.
 */
describe('trafficPurchase.setup and purchaseTraffic on LocalNet', () => {
    it('buys traffic for a user account, and the participant credits it', async () => {
        const auth = localNetAuth(localNetStaticConfig.LOCALNET_USER_ID)

        const admin = (
            await SDK.create({
                auth,
                ledgerClientUrl:
                    localNetStaticConfig.LOCALNET_APP_USER_LEDGER_URL,
                // LocalNet's app-user participant connects to both the global
                // synchronizer -- where Amulet lives -- and an app-synchronizer.
                // A purchase settles an Amulet transfer in the same transaction it
                // exercises the paymaster's contracts, so everything has to run on
                // the global one; with multi-sync the default, the SDK will not
                // guess between the two.
                synchronizerId: (synchronizers) => {
                    const global = synchronizers.find((s) =>
                        s.synchronizerId.startsWith('global-domain::')
                    )
                    if (global === undefined) {
                        throw new Error(
                            'No global-domain synchronizer connected; saw ' +
                                synchronizers
                                    .map((s) => s.synchronizerId)
                                    .join(', ')
                        )
                    }
                    return global.synchronizerId
                },
                amulet: {
                    // Needed so preapproval.command.create has a validator party
                    // to default the proposal's provider to; left out, it has
                    // nothing to fall back to and throws.
                    validatorUrl:
                        localNetStaticConfig.LOCALNET_APP_VALIDATOR_URL,
                    scanApiUrl: localNetStaticConfig.LOCALNET_SCAN_API_URL,
                    registryUrl: localNetStaticConfig.LOCALNET_REGISTRY_API_URL,
                    auth,
                },
                asset: {
                    registries: [
                        localNetStaticConfig.LOCALNET_REGISTRY_API_URL,
                    ],
                    auth,
                },
                // TrafficPurchasePlugin pays through the token namespace.
                token: {
                    registries: [
                        localNetStaticConfig.LOCALNET_REGISTRY_API_URL,
                    ],
                    auth,
                },
                traffic: {},
            })
        ).registerPlugins([TrafficPurchasePlugin])

        const darBytes = await fs.readFile(await trafficPurchaseDarPath())
        await admin.ledger.dar.upload(darBytes, packageId)

        const amuletAsset = await admin.asset.find(
            'Amulet',
            localNetStaticConfig.LOCALNET_REGISTRY_API_URL
        )
        // ConversionRateSpec.instrumentId is the model's two-field InstrumentId,
        // not the richer AssetBody asset.find returns -- the extra fields are
        // rejected outright if sent as part of the Daml record.
        const amulet = { admin: amuletAsset.admin, id: amuletAsset.id }

        const suffix = randomUUID().slice(0, 8)
        const bytesPerAmulet = '1048576' // a mebibyte of traffic per Amulet

        // 1. Set a paymaster up to sell traffic for Amulet. It is an external
        // party with a fixed key, so its id is the one start-localnet told the
        // participant's TEA to trust. Allocation and setup both converge, so
        // reruns against the same LocalNet reuse it.
        const { partyId: paymaster } = await admin.party.external
            .create(trafficPaymasterKeys.publicKey, {
                partyHint: trafficPaymasterPartyHint,
            })
            .sign(trafficPaymasterKeys.privateKey)
            .execute()
        expect(paymaster).toBe(trafficPaymasterPartyId)

        const setup = await admin.trafficPurchase.setup({
            paymaster,
            conversionRates: [
                { instrumentId: amulet, conversionRate: bytesPerAmulet },
            ],
        })
        // Interactive submission prepares one command per transaction, so
        // the plan goes in command by command. Its commands are independent,
        // and setup converges, so a run cut short is finished by the next.
        for (const command of setup.commands) {
            await admin.ledger
                .prepare({ partyId: paymaster, commands: command })
                .sign(trafficPaymasterKeys)
                .execute({ partyId: paymaster })
        }

        // The paymaster's own off-ledger API, which is how the buyer finds the
        // rest: the contracts the setup just created, and -- the point of it --
        // their disclosures, which only the paymaster can produce.
        const ledger = new LedgerProvider({
            baseUrl: localNetStaticConfig.LOCALNET_APP_USER_LEDGER_URL,
            accessTokenProvider: new AuthTokenProvider(auth),
        })
        const paymasterApi = await TrafficPaymasterApi.start({
            traffic: admin.trafficPurchase,
            ledger,
            paymaster,
        })

        // Amulet refuses to settle a direct transfer to a party that has not
        // pre-approved one, so the paymaster needs one before it can be paid.
        if (!(await admin.amulet.preapproval.fetchQuick(paymaster))) {
            const preapprovalCommand =
                await admin.amulet.preapproval.command.create({
                    parties: { receiver: paymaster },
                })
            await admin.ledger
                .prepare({ partyId: paymaster, commands: preapprovalCommand })
                .sign(trafficPaymasterKeys)
                .execute({ partyId: paymaster })
            await admin.amulet.preapproval.fetchStatus(paymaster)
        }

        // The buyer: an external party, since a purchase's execute step needs
        // partySignatures -- a locally hosted party has no key of its own to
        // sign one with.
        const buyerKeys = await admin.keys.generate({ algorithm: 'ed25519' })
        const buyer = await admin.party.external
            .create(buyerKeys.publicKey, {
                partyHint: `traffic_buyer_${suffix}`,
            })
            .sign(buyerKeys.privateKey)
            .execute()

        const [tapCommand, tapDisclosedContracts] = await admin.amulet.tap(
            buyer.partyId,
            '10'
        )
        await admin.ledger
            .prepare({
                partyId: buyer.partyId,
                commands: tapCommand,
                disclosedContracts: tapDisclosedContracts,
            })
            .sign(buyerKeys)
            .execute({ partyId: buyer.partyId })

        // The buyer's own submissions so far are debited from its account, so
        // the credit is measured against where it stood before the purchase.
        const { balance: balanceBefore } = await admin.traffic.getTraffic(
            buyer.partyId
        )

        try {
            // 2. Buy two mebibytes of traffic for the buyer's own account, paid
            // for in Amulet at the rate the setup just priced it at. Nothing of
            // the paymaster's half is stated: the purchaser contract, the
            // receiver, the rate and both disclosures are read off the
            // paymaster's API.
            const trafficAmount = '2097152'
            const terms = await admin.trafficPurchase.getPaymasterTerms({
                paymasterApiUrl: paymasterApi.url,
                instrumentId: 'Amulet',
                registryUrl: localNetStaticConfig.LOCALNET_REGISTRY_API_URL,
            })

            const [purchaseCommand, purchaseDisclosedContracts] =
                await admin.trafficPurchase.purchaseTraffic({
                    ...terms,
                    purchaser: buyer.partyId,
                    instrumentId: 'Amulet',
                    registryUrl: localNetStaticConfig.LOCALNET_REGISTRY_API_URL,
                    targetAccount: buyer.partyId,
                    trafficAmount,
                })

            await admin.ledger
                .prepare({
                    partyId: buyer.partyId,
                    commands: purchaseCommand,
                    disclosedContracts: purchaseDisclosedContracts,
                })
                .sign(buyerKeys)
                .execute({ partyId: buyer.partyId })

            // 3./4. The participant's TEA credits the account asynchronously.
            // The purchase's own submission is debited from the same account,
            // so the net move is the credit less that cost: positive, and at
            // most what was bought.
            const credited = await waitForCredit(
                admin.traffic,
                buyer.partyId,
                balanceBefore
            )
            expect(credited.accountId).toBe(buyer.partyId)
            const netDelta = credited.balance - balanceBefore
            expect(netDelta).toBeGreaterThan(0)
            expect(netDelta).toBeLessThanOrEqual(Number(trafficAmount))
        } finally {
            await paymasterApi.stop()
        }
    })
})

/**
 * Polls until the account's balance rises above `balanceBefore`. A purchase
 * only ever lowers it through debits, so a rise is the TEA's credit landing.
 */
async function waitForCredit(
    traffic: TrafficAccountNamespace,
    accountId: string,
    balanceBefore: number,
    timeoutMs = 60_000
): Promise<TrafficAccount> {
    const deadline = Date.now() + timeoutMs
    for (;;) {
        const account = await traffic.getTraffic(accountId)
        if (account.balance > balanceBefore) return account
        if (Date.now() >= deadline) {
            throw new Error(
                `Traffic account ${accountId} was not credited within ${timeoutMs}ms ` +
                    `(balance ${account.balance}, was ${balanceBefore}). Is LocalNet ` +
                    `running with the top-up config scripts/src/start-localnet.ts adds?`
            )
        }
        await new Promise((resolve) => setTimeout(resolve, 500))
    }
}

/**
 * `damljs/traffic-purchase-models/.daml/dist/traffic-purchase-models-1.0.0.dar`,
 * which `pnpm generate:traffic-purchase` builds. Gitignored, like the rest of
 * the Daml layer's output -- run that once before this test if it is missing.
 */
async function trafficPurchaseDarPath(): Promise<string> {
    const here = path.dirname(fileURLToPath(import.meta.url))
    const darPath = path.join(
        here,
        '../../../../../../damljs/traffic-purchase-models/.daml/dist/traffic-purchase-models-1.0.0.dar'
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
