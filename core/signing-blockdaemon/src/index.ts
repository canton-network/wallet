// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    buildController,
    type CreateKeyParams,
    type CreateKeyResult,
    type GetConfigurationResult,
    type GetKeysResult,
    type GetTransactionParams,
    type GetTransactionResult,
    type GetTransactionsParams,
    type GetTransactionsResult,
    type Key,
    PartyMode,
    type SetConfigurationParams,
    type SetConfigurationResult,
    type SigningDriverInterface,
    SigningProvider,
    type SignMessageResult,
    type SignTransactionParams,
    type SignTransactionResult,
    type SubscribeTransactionsParams,
    type SubscribeTransactionsResult,
    type Transaction,
    type ClaimsFor,
    type KeyAlgorithm,
    supportsSigningAlgorithm,
} from '@canton-network/core-signing-lib'
import {
    ed25519RawPublicKey,
    signingAlgorithmOf,
    toSpkiPublicKey,
} from '@canton-network/core-signing-scheme'
import { getLogger } from '@logtape/logtape'

import { SigningAPIClient, type CantonCaip2 } from './signing-api-sdk.ts'

export {
    SigningAPIClient,
    cantonCaip2Values,
    type CantonCaip2,
} from './signing-api-sdk.ts'

export interface BlockdaemonConfig {
    baseUrl: string
    apiKey: string
    caip2?: CantonCaip2
}

/**
 * Blockdaemon reports why it rejected or failed a request in `metadata`, e.g.
 * `{ ErrorCode: 'M0025', ErrorProperties: { DebugMessage: '…' } }` for a
 * policy block. Only the code is surfaced, as the reason reaches end users and
 * dApps, while `ErrorProperties` is internal debug information.
 */
function failureReason({ status, metadata }: Transaction): string | undefined {
    if (status !== 'rejected' && status !== 'failed') {
        return undefined
    }

    const reason =
        status === 'rejected'
            ? 'Blockdaemon rejected the signing request'
            : 'Blockdaemon failed to sign the request'
    const code: unknown = metadata?.ErrorCode
    return typeof code === 'string' && code
        ? `${reason} (error code ${code})`
        : reason
}

const logger = getLogger([
    'core',
    'signing-blockdaemon',
    'BlockdaemonSigningDriver',
])

/**
 * Returns the Ed25519 keys, raw or SPKI. The signing API returns keys without
 * their algorithm, so it is read from the public key. Keys of other algorithms
 * are left out with a warning instead of failing the whole list.
 *
 * TODO: Ed25519 is the only algorithm this driver signs with. When Blockdaemon
 * supports another one, such as ML-DSA-65, implement signing with it in this
 * driver first, then keep its keys here too.
 */
function filterEd25519Keys(keys: Key[]): Key[] {
    return keys.filter((key) => {
        try {
            if (signingAlgorithmOf(key.publicKey) === 'ed25519') return true
        } catch {
            // not a key of a supported algorithm
        }
        logger.warn(
            'Leaving out key {keyId} ({keyName}): it is not an Ed25519 key',
            { keyId: key.id, keyName: key.name }
        )
        return false
    })
}

function toTransaction(tx: Transaction): Transaction {
    const reason = failureReason(tx)
    return {
        txId: tx.txId,
        status: tx.status,
        ...(tx.signature !== undefined && { signature: tx.signature }),
        ...(tx.publicKey !== undefined && {
            publicKey: toSpkiPublicKey(tx.publicKey),
        }),
        ...(tx.metadata !== undefined && { metadata: tx.metadata }),
        ...(reason !== undefined && { failureReason: reason }),
    }
}

export default class BlockdaemonSigningDriver implements SigningDriverInterface<'email'> {
    private client: SigningAPIClient

    constructor(config: BlockdaemonConfig) {
        this.client = new SigningAPIClient(config.baseUrl)
        this.client.setConfiguration({
            ApiKey: config.apiKey,
            Caip2: config.caip2,
        })
    }

    public partyMode = PartyMode.EXTERNAL
    public signingProvider = SigningProvider.BLOCKDAEMON
    public label = 'Blockdaemon'
    public signingAlgorithms: readonly KeyAlgorithm[] = ['ed25519']
    public requiredClaims = ['email'] as const

    public controller = ({ email }: ClaimsFor<'email'>) =>
        buildController({
            signTransaction: async (
                params: SignTransactionParams
            ): Promise<SignTransactionResult> => {
                try {
                    if (!params.keyIdentifier.publicKey) {
                        return {
                            error: 'key_not_found',
                            error_description:
                                'The provided key identifier must include a publicKey.',
                        }
                    }
                    const tx = await this.client.signTransaction({
                        tx: params.tx,
                        txHash: params.txHash,
                        keyIdentifier: {
                            ...params.keyIdentifier,
                            publicKey: ed25519RawPublicKey(
                                params.keyIdentifier.publicKey
                            ),
                        },
                        ...(params.internalTxId !== undefined && {
                            internalTxId: params.internalTxId,
                        }),
                        userIdentifier: email,
                    })
                    return toTransaction(tx)
                } catch (error) {
                    return {
                        error: 'signing_error',
                        error_description: (error as Error).message,
                    }
                }
            },
            // TODO remove comment below and write a test once implemented
            // v8 ignore next -- @preserve
            signMessage: async (): Promise<SignMessageResult> => {
                return {
                    error: 'not_allowed',
                    error_description:
                        'Signing messages is not yet supported with Blockdaemon.',
                }
            },

            getTransaction: async (
                params: GetTransactionParams
            ): Promise<GetTransactionResult> => {
                try {
                    const tx = await this.client.getTransaction({
                        txId: params.txId,
                    })
                    return toTransaction(tx)
                } catch (error) {
                    return {
                        error: 'transaction_not_found',
                        error_description: (error as Error).message,
                    }
                }
            },

            getTransactions: async (
                params: GetTransactionsParams
            ): Promise<GetTransactionsResult> => {
                if (params.publicKeys || params.txIds) {
                    try {
                        const transactions = await this.client.getTransactions({
                            txIds: params.txIds,
                            publicKeys:
                                params.publicKeys?.map(ed25519RawPublicKey),
                            userIdentifier: email,
                        })
                        return {
                            transactions: transactions.map(toTransaction),
                        }
                    } catch (error) {
                        return {
                            error: 'fetch_error',
                            error_description: (error as Error).message,
                        }
                    }
                } else {
                    return {
                        error: 'bad_arguments',
                        error_description:
                            'either public key or txIds must be supplied',
                    }
                }
            },

            getKeys: async (): Promise<GetKeysResult> => {
                try {
                    const keys = filterEd25519Keys(await this.client.getKeys())
                    return {
                        keys: keys.map((k) => ({
                            id: k.id,
                            name: k.name,
                            publicKey: toSpkiPublicKey(k.publicKey),
                            userIdentifier: email,
                        })),
                    }
                } catch (error) {
                    return {
                        error: 'fetch_error',
                        error_description: (error as Error).message,
                    }
                }
            },

            createKey: async (
                params: CreateKeyParams
            ): Promise<CreateKeyResult> => {
                if (!supportsSigningAlgorithm(this, params.signingAlgorithm)) {
                    return {
                        error: 'bad_arguments',
                        error_description: `Blockdaemon cannot create ${params.signingAlgorithm} keys. Supported signing algorithms: ${this.signingAlgorithms.join(', ')}.`,
                    }
                }

                try {
                    const key = await this.client.createKey({
                        name: params.name,
                        userIdentifier: email,
                    })
                    return {
                        id: key.id,
                        name: key.name,
                        publicKey: toSpkiPublicKey(key.publicKey),
                    }
                } catch (error) {
                    return {
                        error: 'create_key_error',
                        error_description: (error as Error).message,
                    }
                }
            },

            getConfiguration: async (): Promise<GetConfigurationResult> => {
                const config = this.client.getConfiguration()
                return {
                    ...config,
                    ApiKey: config.ApiKey ? '***HIDDEN***' : undefined,
                    MasterKey: config.MasterKey ? '***HIDDEN***' : undefined,
                }
            },

            setConfiguration: async (
                params: SetConfigurationParams
            ): Promise<SetConfigurationResult> => {
                this.client.setConfiguration({
                    BaseURL: params['BaseURL'] as string,
                    ApiKey: params['ApiKey'] as string,
                    MasterKey: params['MasterKey'] as string,
                    Caip2: params['Caip2'] as CantonCaip2,
                })
                return params
            },

            // TODO remove comment below and write a test once / if ever implemented
            // v8 ignore next -- @preserve
            subscribeTransactions: async (
                _params: SubscribeTransactionsParams
            ): Promise<SubscribeTransactionsResult> =>
                Promise.resolve({} as SubscribeTransactionsResult),
        })
}
