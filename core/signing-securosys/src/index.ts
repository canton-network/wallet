// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    buildController,
    type ClaimsFor,
    type CreateKeyParams,
    type CreateKeyResult,
    type GetConfigurationResult,
    type GetKeysResult,
    type GetTransactionParams,
    type GetTransactionResult,
    type GetTransactionsParams,
    type GetTransactionsResult,
    type Key,
    type KeyIdentifier,
    PartyMode,
    type SetConfigurationParams,
    type SetConfigurationResult,
    type SigningDriverInterface,
    type SigningProvider,
    type SignMessageParams,
    type SignMessageResult,
    type SignTransactionParams,
    type SignTransactionResult,
    type SubscribeTransactionsParams,
    type SubscribeTransactionsResult,
    type KeyAlgorithm,
    supportsSigningAlgorithm,
} from '@canton-network/core-signing-lib'
import {
    signingAlgorithmOf,
    toSpkiPublicKey,
} from '@canton-network/core-signing-scheme'
import { getLogger } from '@logtape/logtape'

import {
    keyLabelFromPublicKey,
    SigningAPIClient,
    TsbApiError,
    type SecurosysTSBClientConfig,
    type TsbSignatureAlgorithm,
} from './signing-api-sdk.ts'

export {
    keyLabelFromPublicKey,
    mapTsbStatus,
    normalizePublicKey,
    normalizeSignature,
    SigningAPIClient,
    type SecurosysTSBClientConfig,
    type TsbCreateKeyRequest,
    type TsbSignatureAlgorithm,
} from './signing-api-sdk.ts'

const logger = getLogger([
    'core',
    'signing-securosys',
    'SecurosysSigningDriver',
])

/**
 * Returns the Ed25519 keys, raw or SPKI, telling them by the public key. The
 * signing API may return keys of other algorithms, which are left out with a
 * warning instead of failing the whole list.
 *
 * TODO: Ed25519 is the only algorithm this driver signs with. When Securosys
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

export type SecurosysConfig = SecurosysTSBClientConfig

export const SECUROSYS_SIGNING_PROVIDER = 'securosys' as SigningProvider

export default class SecurosysSigningDriver implements SigningDriverInterface<'sub'> {
    private client: SigningAPIClient

    constructor(config: SecurosysConfig) {
        this.client = new SigningAPIClient(config)
    }

    public partyMode = PartyMode.EXTERNAL
    public signingProvider = SECUROSYS_SIGNING_PROVIDER
    public label = 'Securosys'
    public signingAlgorithms: readonly KeyAlgorithm[] = ['ed25519']
    public requiredClaims = ['sub'] as const

    public controller = ({ sub }: ClaimsFor<'sub'>) =>
        buildController({
            signTransaction: async (
                params: SignTransactionParams
            ): Promise<SignTransactionResult> => {
                try {
                    const keyIdentifier = withDerivedKeyLabel(
                        params.keyIdentifier
                    )
                    if (!keyIdentifier) {
                        return {
                            error: 'key_not_found',
                            error_description:
                                'The provided key identifier must include an id or publicKey.',
                        }
                    }

                    const tx = await this.client.signTransaction({
                        ...params,
                        keyIdentifier,
                        extraParams: {
                            ...params.extraParams,
                            userIdentifier: sub,
                        },
                    })

                    return {
                        txId: tx.txId,
                        status: tx.status,
                        ...(tx.signature !== undefined && {
                            signature: tx.signature,
                        }),
                        ...(tx.publicKey !== undefined && {
                            publicKey: toSpkiPublicKey(tx.publicKey),
                        }),
                        ...(tx.metadata !== undefined && {
                            metadata: tx.metadata,
                        }),
                        ...(tx.failureReason !== undefined && {
                            failureReason: tx.failureReason,
                        }),
                    }
                } catch (error) {
                    return {
                        error: 'signing_error',
                        error_description: errorDescription(error),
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
                                'A non-empty message is required to sign with Securosys.',
                        }
                    }
                    if (
                        params.keyIdentifier?.id === undefined &&
                        params.keyIdentifier?.publicKey === undefined
                    ) {
                        return {
                            error: 'key_not_found',
                            error_description:
                                'The provided key identifier must include an id or publicKey.',
                        }
                    }

                    const tx = await this.client.signMessage({
                        ...params,
                        extraParams: {
                            ...params.extraParams,
                            userIdentifier: sub,
                        },
                    })

                    return {
                        txId: tx.txId,
                        status: tx.status,
                        ...(tx.signature !== undefined && {
                            signature: tx.signature,
                        }),
                    }
                } catch (error) {
                    return {
                        error: 'signing_error',
                        error_description: errorDescription(error),
                    }
                }
            },

            getTransaction: async (
                params: GetTransactionParams
            ): Promise<GetTransactionResult> => {
                try {
                    const tx = await this.client.getTransaction({
                        txId: params.txId,
                    })
                    return {
                        txId: tx.txId,
                        status: tx.status,
                        ...(tx.signature !== undefined && {
                            signature: tx.signature,
                        }),
                        ...(tx.publicKey !== undefined && {
                            publicKey: toSpkiPublicKey(tx.publicKey),
                        }),
                        ...(tx.metadata !== undefined && {
                            metadata: tx.metadata,
                        }),
                        ...(tx.failureReason !== undefined && {
                            failureReason: tx.failureReason,
                        }),
                    }
                } catch (error) {
                    return {
                        error: 'transaction_not_found',
                        error_description: errorDescription(error),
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
                            publicKeys: params.publicKeys,
                        })

                        return {
                            transactions: transactions.map((tx) => ({
                                txId: tx.txId,
                                status: tx.status,
                                ...(tx.signature !== undefined && {
                                    signature: tx.signature,
                                }),
                                ...(tx.publicKey !== undefined && {
                                    publicKey: toSpkiPublicKey(tx.publicKey),
                                }),
                                ...(tx.metadata !== undefined && {
                                    metadata: tx.metadata,
                                }),
                                ...(tx.failureReason !== undefined && {
                                    failureReason: tx.failureReason,
                                }),
                            })),
                        }
                    } catch (error) {
                        return {
                            error: 'fetch_error',
                            error_description: errorDescription(error),
                        }
                    }
                }

                return {
                    error: 'bad_arguments',
                    error_description:
                        'either public key or txIds must be supplied',
                }
            },

            getKeys: async (): Promise<GetKeysResult> => {
                try {
                    const keys = filterEd25519Keys(await this.client.getKeys())
                    return {
                        keys: keys.map((key) => ({
                            id: key.id,
                            name: key.name,
                            publicKey: toSpkiPublicKey(key.publicKey),
                            userIdentifier: sub,
                        })),
                    }
                } catch (error) {
                    return {
                        error: 'fetch_error',
                        error_description: errorDescription(error),
                    }
                }
            },

            createKey: async (
                params: CreateKeyParams
            ): Promise<CreateKeyResult> => {
                if (!supportsSigningAlgorithm(this, params.signingAlgorithm)) {
                    return {
                        error: 'bad_arguments',
                        error_description: `Securosys cannot create ${params.signingAlgorithm} keys. Supported signing algorithms: ${this.signingAlgorithms.join(', ')}.`,
                    }
                }

                try {
                    const key = await this.client.createKey(params)
                    return {
                        id: key.id,
                        name: key.name,
                        publicKey: toSpkiPublicKey(key.publicKey),
                    }
                } catch (error) {
                    return {
                        error: 'create_key_error',
                        error_description: errorDescription(error),
                    }
                }
            },

            getConfiguration: async (): Promise<GetConfigurationResult> => {
                return maskConfiguration(this.client.getConfiguration())
            },

            setConfiguration: async (
                params: SetConfigurationParams
            ): Promise<SetConfigurationResult> => {
                const config = this.client.setConfiguration({
                    BaseURL: params['BaseURL'] as string,
                    KeyManagementApiKey: params[
                        'KeyManagementApiKey'
                    ] as string,
                    KeyOperationApiKey: params['KeyOperationApiKey'] as string,
                    BearerToken: params['BearerToken'] as string,
                    MtlsP12Path: params['MtlsP12Path'] as string,
                    MtlsP12Password: params['MtlsP12Password'] as string,
                    KeyPassword: params['KeyPassword'] as string,
                    SignatureAlgorithm: params[
                        'SignatureAlgorithm'
                    ] as TsbSignatureAlgorithm,
                })
                return maskConfiguration(config)
            },

            subscribeTransactions: async (
                _params: SubscribeTransactionsParams
            ): Promise<SubscribeTransactionsResult> =>
                Promise.resolve({} as SubscribeTransactionsResult),
        })
}

// The message of a failed TSB call carries the raw response body, which only
// goes to the log
function errorDescription(error: unknown): string {
    logger.error('Securosys request failed', { error })
    return error instanceof TsbApiError
        ? error.userMessage
        : (error as Error).message
}

/**
 * Keys created by this driver are labelled from their public key, so derive
 * the label when the caller supplies only the public key. The public key is
 * kept so the client still verifies that the resolved key matches it.
 * Explicit ids are passed through unchanged.
 */
function withDerivedKeyLabel(
    keyIdentifier: KeyIdentifier
): KeyIdentifier | undefined {
    if (keyIdentifier.id !== undefined) {
        return keyIdentifier
    }
    if (keyIdentifier.publicKey === undefined) {
        return undefined
    }
    return {
        ...keyIdentifier,
        id: keyLabelFromPublicKey(keyIdentifier.publicKey),
    }
}

function maskConfiguration(
    config: Record<string, unknown>
): Record<string, unknown> {
    const sensitiveFields = new Set([
        'KeyManagementApiKey',
        'KeyOperationApiKey',
        'BearerToken',
        'MtlsP12Password',
        'KeyPassword',
    ])

    return Object.fromEntries(
        Object.entries(config).map(([key, value]) => [
            key,
            sensitiveFields.has(key) && value ? '***HIDDEN***' : value,
        ])
    )
}
