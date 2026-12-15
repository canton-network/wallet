import { localNetStaticConfig, SDK } from '@canton-network/wallet-sdk'
import { Decimal } from 'decimal.js'

import { configureLogging } from '../utils/configure-logging.ts'
import {
    TOKEN_NAMESPACE_CONFIG,
    TOKEN_PROVIDER_CONFIG_DEFAULT,
    AMULET_NAMESPACE_CONFIG,
    localNetGlobalSynchronizer,
} from '../utils/index.ts'
import { batchTap } from './utils.ts'
const logger = await configureLogging()

const sdk = await SDK.create({
    auth: TOKEN_PROVIDER_CONFIG_DEFAULT,
    ledgerClientUrl: localNetStaticConfig.LOCALNET_APP_USER_LEDGER_URL,
    synchronizerId: localNetGlobalSynchronizer,
    token: TOKEN_NAMESPACE_CONFIG,
    amulet: AMULET_NAMESPACE_CONFIG,
})

const aliceKeys = await sdk.keys.generate({ algorithm: 'ed25519' })

const alice = await sdk.party.external
    .create(aliceKeys.publicKey, {
        partyHint: 'v1-06-alice',
    })
    .sign(aliceKeys.privateKey)
    .execute()

// Mint holdings for alice

const TOTAL_TAPS = 115
const BATCH_SIZE = 10

const totalSum = await batchTap(
    TOTAL_TAPS,
    BATCH_SIZE,
    sdk,
    alice.partyId,
    aliceKeys.privateKey,
    logger
)

const utxosAlice = await sdk.token.v1.utxos.list({
    partyId: alice.partyId,
})

logger.info(`number of unlocked utxos for alice ${utxosAlice.length}`)

const [mergeUtxoCommands, mergedDisclosedContracts] =
    await sdk.token.v1.utxos.merge({
        partyId: alice.partyId,
    })

const mergePromises = mergeUtxoCommands.map((mergeCommand) => {
    return sdk.ledger
        .prepare({
            partyId: alice.partyId,
            commands: mergeCommand,
            disclosedContracts: mergedDisclosedContracts,
        })
        .sign(aliceKeys.privateKey)
        .execute({ partyId: alice.partyId })
})

await Promise.all(mergePromises)

const utxosAliceMerged = await sdk.token.v1.utxos.list({
    partyId: alice.partyId,
})

const result = {
    length: utxosAliceMerged.length,
    amount: utxosAliceMerged.reduce(
        (acc, utxo) => acc.plus(new Decimal(utxo.interfaceViewValue.amount)),
        new Decimal(0)
    ),
}

if (result.length !== 2 || !result.amount.equals(totalSum))
    throw Error('Utxos were not merged successfully')
