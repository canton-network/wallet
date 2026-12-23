// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    buildController,
    type ClaimsFor,
    type CreateKeyParams,
    type CreateKeyResult,
    type Error as RpcError,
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
    type KeyAlgorithm,
    supportsSigningAlgorithm,
} from '@canton-network/core-signing-lib'
import {
    ed25519RawPublicKey,
    signingAlgorithmOf,
    toSpkiPublicKey,
} from '@canton-network/core-signing-scheme'
import { getLogger } from '@logtape/logtape'

import {
    type DsrvApiError,
    DsrvHttpError,
    DsrvSigningApiClient,
} from './signing-api-client.ts'

export {
    DsrvHttpError,
    DsrvSigningApiClient,
    type CreateKeyRequest,
    type DsrvApiError,
    type DsrvSigningApiConfiguration,
    type DsrvSigningOperation,
    type GetTransactionRequest,
    type GetTransactionsRequest,
    type SignTransactionRequest,
} from './signing-api-client.ts'

const logger = getLogger(['core', 'signing-dsrv', 'DsrvSigningDriver'])

export interface DsrvConfig {
    /** Base URL of the DSRV signing API, called at `{baseUrl}/api/signing/{operation}` */
    baseUrl: string
    /**
     * Sent as `Authorization: Bearer <token>` on every request. It identifies
     * the calling Wallet Gateway, not the user or the request.
     */
    bearerToken: string
}

function isApiError(result: object): result is DsrvApiError {
    return 'error' in result && typeof result.error === 'string'
}

function toRpcError(result: DsrvApiError): RpcError {
    return {
        error: result.error,
        error_description: result.error_description ?? result.error,
    }
}

/**
 * The signing API reports why it rejected a request in `metadata.error`,
 * e.g. `POLICY_DENIED: ...`.
 */
function failureReason({ status, metadata }: Transaction): string | undefined {
    if (status !== 'rejected' && status !== 'failed') {
        return undefined
    }

    const reason =
        status === 'rejected'
            ? 'DSRV rejected the signing request'
            : 'DSRV failed to sign the request'
    const error: unknown = metadata?.error
    return typeof error === 'string' && error ? `${reason} (${error})` : reason
}

function toTransaction(tx: Transaction): Transaction {
    // The Wallet Gateway fails on a signed transaction without a signature,
    // so it stays pending until the signature is there
    const status =
        tx.status === 'signed' && !tx.signature ? 'pending' : tx.status
    const reason = failureReason(tx)
    return {
        txId: tx.txId,
        status,
        ...(tx.signature !== undefined && { signature: tx.signature }),
        ...(tx.publicKey !== undefined && {
            publicKey: toSpkiPublicKey(tx.publicKey),
        }),
        ...(tx.metadata !== undefined && { metadata: tx.metadata }),
        ...(reason !== undefined && { failureReason: reason }),
    }
}

// The message of a failed signing API call carries the raw response body,
// which only goes to the log
function errorDescription(error: unknown): string {
    logger.error('DSRV signing API request failed', { error })
    return error instanceof DsrvHttpError
        ? error.userMessage
        : (error as Error).message
}

/**
 * Returns the Ed25519 keys, raw or SPKI. The signing API returns keys without
 * their algorithm, so it is read from the public key. Keys of other algorithms
 * are left out with a warning instead of failing the whole list.
 *
 * TODO: Ed25519 is the only algorithm this driver signs with. When DSRV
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

function toKey(key: Key): Key {
    return {
        id: key.id,
        name: key.name,
        publicKey: toSpkiPublicKey(key.publicKey),
    }
}

export default class DsrvSigningDriver implements SigningDriverInterface<'sub'> {
    private client: DsrvSigningApiClient

    constructor(config: DsrvConfig) {
        this.client = new DsrvSigningApiClient(
            config.baseUrl,
            config.bearerToken
        )
    }

    public partyMode = PartyMode.EXTERNAL
    public requiredClaims = ['sub'] as const
    public signingProvider = SigningProvider.DSRV
    public label = 'DSRV'
    public signingAlgorithms: readonly KeyAlgorithm[] = ['ed25519']

    public controller = ({ sub }: ClaimsFor<'sub'>) => {
        // The Wallet Gateway user is sent along for the signing API's audit
        // trail. It is not a credential.
        const requestedBy = { requestedBy: sub }

        return buildController({
            createKey: async (
                params: CreateKeyParams
            ): Promise<CreateKeyResult> => {
                if (!supportsSigningAlgorithm(this, params.signingAlgorithm)) {
                    return {
                        error: 'bad_arguments',
                        error_description: `DSRV cannot create ${params.signingAlgorithm} keys. Supported signing algorithms: ${this.signingAlgorithms.join(', ')}.`,
                    }
                }

                try {
                    const result = await this.client.createKey({
                        name: params.name,
                        ...requestedBy,
                    })
                    return isApiError(result)
                        ? toRpcError(result)
                        : toKey(result)
                } catch (error) {
                    return {
                        error: 'create_key_error',
                        error_description: errorDescription(error),
                    }
                }
            },

            getKeys: async (): Promise<GetKeysResult> => {
                try {
                    const result = await this.client.getKeys()
                    return isApiError(result)
                        ? toRpcError(result)
                        : { keys: filterEd25519Keys(result.keys).map(toKey) }
                } catch (error) {
                    return {
                        error: 'fetch_error',
                        error_description: errorDescription(error),
                    }
                }
            },

            signTransaction: async (
                params: SignTransactionParams
            ): Promise<SignTransactionResult> => {
                try {
                    const result = await this.client.signTransaction({
                        tx: params.tx,
                        txHash: params.txHash,
                        keyIdentifier: params.keyIdentifier.publicKey
                            ? {
                                  ...params.keyIdentifier,
                                  publicKey: ed25519RawPublicKey(
                                      params.keyIdentifier.publicKey
                                  ),
                              }
                            : params.keyIdentifier,
                        ...(params.internalTxId !== undefined && {
                            internalTxId: params.internalTxId,
                        }),
                        ...requestedBy,
                    })
                    return isApiError(result)
                        ? toRpcError(result)
                        : toTransaction(result)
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
                    const result = await this.client.getTransaction({
                        txId: params.txId,
                    })
                    return isApiError(result)
                        ? toRpcError(result)
                        : toTransaction(result)
                } catch (error) {
                    return {
                        error: 'fetch_error',
                        error_description: errorDescription(error),
                    }
                }
            },

            getTransactions: async (
                params: GetTransactionsParams
            ): Promise<GetTransactionsResult> => {
                if (!params.txIds && !params.publicKeys) {
                    return {
                        error: 'bad_arguments',
                        error_description:
                            'either public key or txIds must be supplied',
                    }
                }
                try {
                    const result = await this.client.getTransactions({
                        ...(params.txIds && { txIds: params.txIds }),
                        ...(params.publicKeys && {
                            publicKeys:
                                params.publicKeys.map(ed25519RawPublicKey),
                        }),
                    })
                    return isApiError(result)
                        ? toRpcError(result)
                        : {
                              transactions: (result.transactions ?? []).map(
                                  toTransaction
                              ),
                          }
                } catch (error) {
                    return {
                        error: 'fetch_error',
                        error_description: errorDescription(error),
                    }
                }
            },

            // The signing API signs prepared transaction hashes only
            signMessage: async (): Promise<SignMessageResult> => ({
                error: 'not_allowed',
                error_description:
                    'Signing messages is not supported by the DSRV signing provider.',
            }),

            getConfiguration: async (): Promise<GetConfigurationResult> =>
                this.client.getConfiguration(),

            setConfiguration: async (
                params: SetConfigurationParams
            ): Promise<SetConfigurationResult> => {
                const { baseUrl, bearerToken } = params
                return this.client.setConfiguration({
                    ...(typeof baseUrl === 'string' && { baseUrl }),
                    ...(typeof bearerToken === 'string' && { bearerToken }),
                })
            },

            // TODO remove comment below and write a test once / if ever implemented
            // v8 ignore next -- @preserve
            subscribeTransactions: async (
                _params: SubscribeTransactionsParams
            ): Promise<SubscribeTransactionsResult> =>
                Promise.resolve({} as SubscribeTransactionsResult),
        })
    }
}
