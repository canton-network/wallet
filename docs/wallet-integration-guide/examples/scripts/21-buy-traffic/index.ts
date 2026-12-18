import fs from 'fs/promises'
import path from 'path'
import { fileURLToPath } from 'url'

import { packageId } from '@canton-network/core-traffic-purchase'
import {
    localNetStaticConfig,
    SDK,
    TrafficPurchasePlugin,
} from '@canton-network/wallet-sdk'

import { configureLogging } from '../utils/configure-logging.ts'
import {
    AMULET_NAMESPACE_CONFIG,
    ASSET_CONFIG,
    TOKEN_NAMESPACE_CONFIG,
    TOKEN_PROVIDER_CONFIG_DEFAULT,
    localNetGlobalSynchronizer,
} from '../utils/index.ts'
import {
    paymasterKeys,
    paymasterPartyHint,
    paymasterPartyId,
} from './_paymaster-identity.ts'

const logger = await configureLogging()

// The plugin pays through the token namespace; `traffic` reads the balance.
const sdk = (
    await SDK.create({
        auth: TOKEN_PROVIDER_CONFIG_DEFAULT,
        ledgerClientUrl: localNetStaticConfig.LOCALNET_APP_USER_LEDGER_URL,
        synchronizerId: localNetGlobalSynchronizer,
        amulet: AMULET_NAMESPACE_CONFIG,
        asset: ASSET_CONFIG,
        token: TOKEN_NAMESPACE_CONFIG,
        traffic: {},
    })
).registerPlugins([TrafficPurchasePlugin])

// The reference model's DAR, built by `pnpm generate:traffic-purchase`.
const here = path.dirname(fileURLToPath(import.meta.url))
const darBytes = await fs.readFile(
    path.join(
        here,
        '../../../../../damljs/traffic-purchase-models/dist/traffic-purchase-models-1.0.0.dar'
    )
)
await sdk.ledger.dar.upload(darBytes, packageId)

// 1. The paymaster sells traffic for Amulet.
const { partyId: paymaster } = await sdk.party.external
    .create(paymasterKeys.publicKey, { partyHint: paymasterPartyHint })
    .sign(paymasterKeys.privateKey)
    .execute()
if (paymaster !== paymasterPartyId) {
    throw new Error(`Expected paymaster ${paymasterPartyId}, got ${paymaster}`)
}

const amulet = await sdk.asset.find(
    'Amulet',
    localNetStaticConfig.LOCALNET_REGISTRY_API_URL
)
const setupParams = {
    paymaster,
    conversionRates: [
        {
            instrumentId: { admin: amulet.admin, id: amulet.id },
            conversionRate: '1048576', // traffic bytes per Amulet
        },
    ],
}

// `setup` returns only the commands still needed, so a repeat run has none.
// Interactive submission takes one command per transaction. The commands are
// independent, and a run cut short is finished by the next `setup`.
const plan = await sdk.trafficPurchase.setup(setupParams)
for (const command of plan.commands) {
    await sdk.ledger
        .prepare({ partyId: paymaster, commands: command })
        .sign(paymasterKeys)
        .execute({ partyId: paymaster })
}

// The paymaster receives Amulet as a direct transfer, which needs a preapproval.
if (!(await sdk.amulet.preapproval.fetchQuick(paymaster))) {
    const preapprovalCommand = await sdk.amulet.preapproval.command.create({
        parties: { receiver: paymaster },
    })
    await sdk.ledger
        .prepare({ partyId: paymaster, commands: preapprovalCommand })
        .sign(paymasterKeys)
        .execute({ partyId: paymaster })
    await sdk.amulet.preapproval.fetchStatus(paymaster)
}

// 2. The paymaster hands buyers its terms. Usually its API serves them, read
// with `getPaymasterTerms`; here they come from the ledger. A repeat `setup`
// plans nothing and discloses both contracts.
const live = await sdk.trafficPurchase.setup(setupParams)
const { trafficPurchasers, conversionRates } =
    await sdk.trafficPurchase.readTrafficSetup(paymaster)
const [purchaser] = trafficPurchasers
const [rate] = conversionRates
if (purchaser === undefined || rate === undefined) {
    throw new Error(`Paymaster ${paymaster} has no purchaser or rate`)
}

// 3. A buyer, holding Amulet, buys traffic for its own account.
const buyerKeys = await sdk.keys.generate({ algorithm: 'ed25519' })
const buyer = await sdk.party.external
    .create(buyerKeys.publicKey, { partyHint: 'v1-21-traffic-buyer' })
    .sign(buyerKeys.privateKey)
    .execute()

const [tapCommand, tapDisclosedContracts] = await sdk.amulet.tap(
    buyer.partyId,
    '10'
)
await sdk.ledger
    .prepare({
        partyId: buyer.partyId,
        commands: tapCommand,
        disclosedContracts: tapDisclosedContracts,
    })
    .sign(buyerKeys)
    .execute({ partyId: buyer.partyId })

const { balance: balanceBefore } = await sdk.traffic.getTraffic(buyer.partyId)

const trafficAmount = '2097152'
const [purchaseCommand, purchaseDisclosedContracts] =
    await sdk.trafficPurchase.purchaseTraffic({
        purchaser: buyer.partyId,
        trafficPurchaserCid: purchaser.contractId,
        conversionRateCid: rate.contractId,
        paymasterReceiver: purchaser.paymasterReceiver ?? paymaster,
        conversionRate: rate.conversionRate,
        disclosedContracts: live.disclosedContracts,
        instrumentId: 'Amulet',
        registryUrl: localNetStaticConfig.LOCALNET_REGISTRY_API_URL,
        targetAccount: buyer.partyId,
        trafficAmount,
    })

await sdk.ledger
    .prepare({
        partyId: buyer.partyId,
        commands: purchaseCommand,
        disclosedContracts: purchaseDisclosedContracts,
    })
    .sign(buyerKeys)
    .execute({ partyId: buyer.partyId })

// 4. The participant credits the account once it sees the purchase.
const deadline = Date.now() + 60_000
for (;;) {
    const { balance } = await sdk.traffic.getTraffic(buyer.partyId)
    if (balance - balanceBefore > Number(trafficAmount)) {
        throw new Error(
            `Credited ${balance - balanceBefore}, more than the ${trafficAmount} bought`
        )
    }
    if (balance > balanceBefore) {
        logger.info(
            { account: buyer.partyId, balanceBefore, balance, trafficAmount },
            'Traffic credited'
        )
        break
    }
    if (Date.now() >= deadline) {
        throw new Error(
            `Traffic account ${buyer.partyId} was not credited within 60s ` +
                `(balance ${balance}, was ${balanceBefore})`
        )
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
}
