// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    buildController,
    PartyMode,
    type SigningDriverInterface,
    SigningProvider,
    type SignMessageResult,
    type KeyAlgorithm,
} from '@canton-network/core-signing-lib'
import type {
    SignMessageParams,
    SignTransactionParams,
    SignTransactionResult,
    GetTransactionParams,
    GetTransactionResult,
    GetTransactionsResult,
    GetTransactionsParams,
    GetKeysResult,
    CreateKeyParams,
    CreateKeyResult,
    GetConfigurationResult,
    SetConfigurationParams,
    SubscribeTransactionsParams,
    SubscribeTransactionsResult,
    SetConfigurationResult,
    Transaction,
    ClaimsFor,
} from '@canton-network/core-signing-lib'
import {
    ed25519RawPublicKey,
    toSpkiPublicKey,
} from '@canton-network/core-signing-scheme'
import _ from 'lodash'
import { z } from 'zod'

import type { FireblocksApiKeyInfo } from './fireblocks.ts'
import { FireblocksHandler } from './fireblocks.ts'

export interface FireblocksConfig {
    defaultKeyInfo?: FireblocksApiKeyInfo
    userApiKeys: Map<string, FireblocksApiKeyInfo>
    apiPath?: string
    coinType?: number
}

const FireblocksApiKeyInfoSchema = z.object({
    apiKey: z.string(),
    apiSecret: z.string(),
})

const FireblocksConfigSchema = z.object({
    defaultApiKey: FireblocksApiKeyInfoSchema.optional(),
    userApiKeys: z.map(z.string(), FireblocksApiKeyInfoSchema),
    apiPath: z.string().optional(),
    coinType: z.number().optional(),
})

const createFireblocksHandler = (
    config: FireblocksConfig
): FireblocksHandler => {
    return new FireblocksHandler(
        config.defaultKeyInfo
            ? {
                  apiKey: config.defaultKeyInfo.apiKey,
                  apiSecret: config.defaultKeyInfo.apiSecret,
              }
            : undefined,
        config.userApiKeys,
        config.apiPath || 'https://api.fireblocks.io/v1',
        config.coinType
    )
}

function toBase64(hexString: string): string
function toBase64(hexString?: string): string | undefined
function toBase64(hexString?: string): string | undefined {
    return hexString && Buffer.from(hexString, 'hex').toString('base64')
}

function toHex(base64String: string): string
function toHex(base64String?: string): string | undefined
function toHex(base64String?: string): string | undefined {
    return base64String && Buffer.from(base64String, 'base64').toString('hex')
}

/** Fireblocks' hex form of a public key given raw or SPKI */
const toFireblocksPublicKey = (publicKey: string): string =>
    toHex(ed25519RawPublicKey(publicKey))

/** The base64 SPKI form of a public key given in Fireblocks' hex form */
function fromFireblocksPublicKey(publicKey: string): string
function fromFireblocksPublicKey(publicKey?: string): string | undefined
function fromFireblocksPublicKey(publicKey?: string): string | undefined {
    return publicKey && toSpkiPublicKey(toBase64(publicKey))
}

export default class FireblocksSigningDriver implements SigningDriverInterface<'sub'> {
    private fireblocks: FireblocksHandler
    private config: FireblocksConfig

    constructor(config: FireblocksConfig) {
        this.config = config
        this.fireblocks = createFireblocksHandler(config)
    }
    public partyMode = PartyMode.EXTERNAL
    public signingProvider = SigningProvider.FIREBLOCKS
    public label = 'Fireblocks'
    // Fireblocks keys are created in Fireblocks, not through the Wallet Gateway
    public signingAlgorithms: readonly KeyAlgorithm[] = []
    public requiredClaims = ['sub'] as const

    public controller = ({ sub }: ClaimsFor<'sub'>) =>
        buildController({
            signTransaction: async (
                params: SignTransactionParams
            ): Promise<SignTransactionResult> => {
                // TODO: validate transaction here

                try {
                    const hexKeyIdentifier = params.keyIdentifier.publicKey
                        ? {
                              publicKey: toFireblocksPublicKey(
                                  params.keyIdentifier.publicKey
                              ),
                          }
                        : params.keyIdentifier

                    const tx = await this.fireblocks.signTransaction(
                        sub,
                        toHex(params.txHash),
                        hexKeyIdentifier,
                        `Signing transaction with public key ${hexKeyIdentifier.publicKey}`,
                        params.internalTxId
                    )

                    return {
                        txId: tx.txId,
                        status: tx.status,
                        signature: toBase64(tx.signature),
                        publicKey: fromFireblocksPublicKey(tx.publicKey),
                        ...(tx.failureReason && {
                            failureReason: tx.failureReason,
                        }),
                    }
                } catch (error) {
                    return {
                        error: 'signing_error',
                        error_description: (error as Error).message,
                    }
                }
            },

            signMessage: async (
                params: SignMessageParams
            ): Promise<SignMessageResult> => {
                try {
                    if (params.message.length === 0) {
                        return {
                            error: 'bad_arguments',
                            error_description:
                                'A non-empty message is required to sign with Fireblocks.',
                        }
                    }
                    if (!params.keyIdentifier?.publicKey) {
                        return {
                            error: 'key_not_found',
                            error_description:
                                'The provided key identifier must include a publicKey.',
                        }
                    }

                    const messageHex = Buffer.from(
                        params.message,
                        'utf8'
                    ).toString('hex')
                    const publicKey = toFireblocksPublicKey(
                        params.keyIdentifier.publicKey
                    )
                    const tx = await this.fireblocks.signTransaction(
                        sub,
                        messageHex,
                        { publicKey },
                        `Signing message with public key ${publicKey}`,
                        params.internalTxId
                    )

                    return {
                        txId: tx.txId,
                        status: tx.status,
                        ...(tx.signature
                            ? { signature: toBase64(tx.signature) }
                            : {}),
                        ...(tx.failureReason && {
                            failureReason: tx.failureReason,
                        }),
                    }
                } catch (error) {
                    return {
                        error: 'signing_error',
                        error_description: (error as Error).message,
                    }
                }
            },

            getTransaction: async (
                params: GetTransactionParams
            ): Promise<GetTransactionResult> => {
                try {
                    const tx = await this.fireblocks.getTransaction(
                        sub,
                        params.txId
                    )
                    if (!tx) {
                        return {
                            error: 'transaction_not_found',
                            error_description:
                                'The requested transaction does not exist.',
                        }
                    }
                    let publicKey: string | undefined
                    try {
                        publicKey = fromFireblocksPublicKey(tx.publicKey)
                    } catch (error) {
                        return {
                            error: 'unsupported_key',
                            error_description: `Fireblocks returned public key ${tx.publicKey} for transaction ${tx.txId}, which is not a supported key: ${(error as Error).message}`,
                        }
                    }
                    return {
                        txId: tx.txId,
                        status: tx.status,
                        signature: toBase64(tx.signature),
                        publicKey,
                        ...(tx.failureReason && {
                            failureReason: tx.failureReason,
                        }),
                    } as GetTransactionResult
                } catch (error) {
                    return {
                        error: 'fetch_error',
                        error_description: (error as Error).message,
                    }
                }
            },

            getTransactions: async (
                params: GetTransactionsParams
            ): Promise<GetTransactionsResult> => {
                const transactions: Transaction[] = []
                if (params.publicKeys || params.txIds) {
                    let publicKeys: Set<string>
                    try {
                        publicKeys = new Set(
                            params.publicKeys?.map(toFireblocksPublicKey)
                        )
                    } catch (error) {
                        return {
                            error: 'bad_arguments',
                            error_description: (error as Error).message,
                        }
                    }
                    const txIds = new Set(params.txIds)
                    for await (const tx of this.fireblocks.getTransactions(
                        sub
                    )) {
                        if (
                            txIds.has(tx.txId) ||
                            publicKeys.has(tx.publicKey || '')
                        ) {
                            transactions.push({
                                txId: tx.txId,
                                status: tx.status,
                                signature: toBase64(tx.signature),
                                publicKey: fromFireblocksPublicKey(
                                    tx.publicKey
                                ),
                                ...(tx.failureReason && {
                                    failureReason: tx.failureReason,
                                }),
                            })
                        }
                        if (
                            params.txIds &&
                            !params.publicKeys &&
                            transactions.length == txIds.size
                        ) {
                            // stop if we are filtering by only txIds and have found all requested transactions
                            break
                        }
                    }
                    return {
                        transactions: transactions,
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
                    const keys = await this.fireblocks.getPublicKeys(sub)
                    return {
                        keys: keys.map((k) => ({
                            id: k.derivationPath.join('-'),
                            name: k.name,
                            publicKey: fromFireblocksPublicKey(k.publicKey),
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
                _params: CreateKeyParams
            ): Promise<CreateKeyResult> => {
                return {
                    error: 'not_allowed',
                    error_description:
                        'Creating a Fireblocks key through the Wallet Gateway is not allowed, please create new keys directly in Fireblocks.',
                }
            },

            getConfiguration: async (): Promise<GetConfigurationResult> => {
                const hideFireblocksKeySecret = (
                    keyInfo: FireblocksApiKeyInfo | undefined
                ): FireblocksApiKeyInfo | undefined => {
                    return keyInfo
                        ? {
                              apiKey: keyInfo.apiKey,
                              apiSecret: '***HIDDEN***',
                          }
                        : undefined
                }

                return {
                    ...this.config,
                    defaultKeyInfo: hideFireblocksKeySecret(
                        this.config.defaultKeyInfo
                    ),
                    userApiKeys: new Map(
                        [...this.config.userApiKeys].map(([k, v]) => [
                            k,
                            hideFireblocksKeySecret(v),
                        ])
                    ),
                }
            },

            setConfiguration: async (
                params: SetConfigurationParams
            ): Promise<SetConfigurationResult> => {
                const validated = FireblocksConfigSchema.safeParse(params)
                if (!validated.success) {
                    return {
                        error: 'bad_arguments',
                        error_description: validated.error.message,
                    }
                }
                if (!_.isEqual(validated.data, this.config)) {
                    this.config = validated.data
                    this.fireblocks = createFireblocksHandler(this.config)
                }
                return params
            },

            // TODO: implement subscribeTransactions - we will need to figure out how to handle subscriptions
            //  when the controller is not running in a server context
            // v8 ignore next -- @preserve
            subscribeTransactions: async (
                _params: SubscribeTransactionsParams
            ): Promise<SubscribeTransactionsResult> =>
                Promise.resolve({} as SubscribeTransactionsResult),
        })
}
