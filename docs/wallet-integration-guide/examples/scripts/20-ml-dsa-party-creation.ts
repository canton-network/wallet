import { SDK, type TokenProviderConfig } from '@canton-network/wallet-sdk'

import { configureLogging } from './utils/configure-logging.ts'

const cantonLedgerUrl = 'http://127.0.0.1:5003'
const mockOauth: TokenProviderConfig = {
    method: 'client_credentials',
    configUrl: 'http://127.0.0.1:8889/.well-known/openid-configuration',
    credentials: {
        clientId: 'participant_admin',
        clientSecret: 'unsafe',
        scope: 'daml_ledger_api',
        audience:
            'https://daml.com/jwt/aud/participant/participant1::1220d44fc1c3ba0b5bdf7b956ee71bc94ebe2d23258dc268fdf0824fbaeff2c61424',
    },
}

const logger = await configureLogging()

const sdk = await SDK.create({
    auth: mockOauth,
    ledgerClientUrl: cantonLedgerUrl,
})

const senderKeys = await sdk.keys.generate({ algorithm: 'ml-dsa-65' })

const sender = await sdk.party.external
    .create(senderKeys.publicKey, {
        partyHint: 'v1-20-alice',
        algorithm: 'ml-dsa-65',
    })
    .sign(senderKeys.privateKey)
    .execute()

const senderFingerprint = await sdk.keys.fingerprint(senderKeys.publicKey)

logger.info({ sender, senderFingerprint }, 'Sender party representation:')

if (sender.publicKeyFingerprint !== senderFingerprint)
    throw Error('Inconsistent fingerprints')

logger.info('ml-dsa party allocated')

// const receiverKeys = await sdk.keys.generate({ algorithm: 'ml-dsa-65' })

// const receiverPartyCreation = sdk.party.external.create(
//     receiverKeys.publicKey,
//     {
//         partyHint: 'v1-01-bob',
//     }
// )

// const unsignedReceiver = await receiverPartyCreation.topology()

// // external signing simulation
// const receiverPartySignature = signTransactionHash(
//     unsignedReceiver.multiHash,
//     receiverKeys.privateKey
// )

// const signedReceiverParty = await receiverPartyCreation.execute(
//     receiverPartySignature
// )

// logger.info({ signedReceiverParty }, 'Receiver party representation:')

// const pingCommand = [
//     {
//         CreateCommand: {
//             templateId:
//                 '#canton-builtin-admin-workflow-ping:Canton.Internal.Ping:Ping',
//             createArguments: {
//                 id: crypto.randomUUID(),
//                 initiator: sender.partyId,
//                 responder: sender.partyId,
//             },
//         },
//     },
// ]

// logger.info({ pingCommand }, 'Ping command to be submitted:')

// await sdk.ledger
//     .prepare({
//         partyId: sender.partyId,
//         commands: pingCommand,
//         disclosedContracts: [],
//     })
//     .sign(senderKeys.privateKey)
//     .execute({ partyId: sender.partyId })

// logger.info('Ping command submitted with online signing')

// Forcefully exit to prevent floating ledger retries from crashing the event loop
process.exit(0)
