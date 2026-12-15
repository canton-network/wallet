import {
    localNetStaticConfig,
    SDK,
    signingScheme,
} from '@canton-network/wallet-sdk'

import { configureLogging } from './utils/configure-logging.ts'
import {
    localNetGlobalSynchronizer,
    TOKEN_PROVIDER_CONFIG_DEFAULT,
} from './utils/index.ts'

const logger = await configureLogging()

const sdk = await SDK.create({
    auth: TOKEN_PROVIDER_CONFIG_DEFAULT,
    ledgerClientUrl: localNetStaticConfig.LOCALNET_APP_USER_LEDGER_URL,
    synchronizerId: localNetGlobalSynchronizer,
})
const senderKeys = await sdk.keys.generate({ algorithm: 'ml-dsa-65' })

const sender = await sdk.party.external
    .create(senderKeys.publicKey, {
        partyHint: 'v1-20-alice',
    })
    .sign(senderKeys.privateKey)
    .execute()

const senderFingerprint = await sdk.keys.fingerprint(senderKeys.publicKey)

logger.info({ sender, senderFingerprint }, 'Sender party representation:')

if (sender.publicKeyFingerprint !== senderFingerprint)
    throw Error('Inconsistent fingerprints')

logger.info('Party allocated using ml-dsa-65 signing keys')

const senderPingCommand = sdk.utils.ping.create([
    { initiator: sender.partyId, responder: sender.partyId },
])

const onlineResult = await sdk.ledger
    .prepare({
        partyId: sender.partyId,
        commands: senderPingCommand,
        disclosedContracts: [],
    })
    .sign(senderKeys.privateKey, { publicKey: senderKeys.publicKey })
    .execute({ partyId: sender.partyId })

logger.info(
    { updateId: onlineResult.updateId },
    `Ping command submitted with online-ml-dsa-signing`
)

/**
 * Offline signing example: sign prepared tx hash without chaining the commands,
 * then pass public key to fromSignature() so execute() labels signature ML-DSA-65
 * This simulates offline signing where the private key is held out of script, for example through a signing provider
 */

const { response: preparedPingCommandResponse } = await sdk.ledger
    .prepare({
        partyId: sender.partyId,
        commands: senderPingCommand,
        disclosedContracts: [],
    })
    .toJSON()
const mlDsa65 = signingScheme('ml-dsa-65')

const signature = await mlDsa65.signTransactionHash(
    preparedPingCommandResponse.preparedTransactionHash,
    senderKeys.privateKey
)

if (
    !(await mlDsa65.verifySignedTxHash(
        preparedPingCommandResponse.preparedTransactionHash,
        senderKeys.publicKey,
        signature
    ))
) {
    throw new Error('ml-dsa-65 signature is not verified')
}

const signed = sdk.ledger.fromSignature(
    preparedPingCommandResponse,
    signature,
    senderKeys.publicKey
)

const offlineResult = await sdk.ledger.execute(signed, {
    partyId: sender.partyId,
})

logger.info(
    { updateId: offlineResult.updateId },
    `Ping command submitted with offline ml-dsa-65 signing`
)

// Forcefully exit to prevent floating ledger retries from crashing the event loop
process.exit(0)
