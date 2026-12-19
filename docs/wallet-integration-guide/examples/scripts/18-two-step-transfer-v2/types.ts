import type { GenerateTransactionResponse } from '@canton-network/core-ledger-client'
import type { KeyPair } from '@canton-network/wallet-sdk'
import type { SDKInterface } from '@canton-network/wallet-sdk'
import type { Logger } from 'pino'

export type TransferTestScriptParameters = {
    sdk: SDKInterface<'token'>
    sender: GenerateTransactionResponse
    receiver: GenerateTransactionResponse
    senderKeys: KeyPair
    receiverKeys: KeyPair
    registryUrl: URL
    logger: Logger
}
