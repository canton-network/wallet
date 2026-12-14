import { localNetStaticConfig, SDK } from '@canton-network/wallet-sdk'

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

logger.info('ml-dsa-65 party allocated')
process.exit(0)
