// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

// Disabled unused vars rule to allow for future implementations
/* oxlint-disable no-unused-vars */
import {
    buildController,
    PartyMode,
    type SigningDriverInterface,
    SigningProvider,
    type SigningDriverStore,
    type SigningTransaction,
    type SigningKey,
    supportsSigningAlgorithm,
} from '@canton-network/core-signing-lib'
import type {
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
    SignMessageParams,
    SignMessageResult,
    ClaimsFor,
    KeyAlgorithm,
} from '@canton-network/core-signing-lib'
import {
    isLocalSigningAlgorithm,
    signingAlgorithmOf,
    signingScheme,
    toSpkiPublicKey,
    type LocalSigningAlgorithm,
    type SigningAlgorithm,
} from '@canton-network/core-signing-scheme'

interface InternalKey {
    id: string
    name: string
    publicKey: string
    privateKey: string
}

interface InternalTransaction {
    id: string
    hash: string
    signature: string
    publicKey: string
    createdAt: Date
}
const convertInternalTransaction = (tx: InternalTransaction): Transaction => {
    return {
        txId: tx.id,
        status: 'signed',
        signature: tx.signature,
        publicKey: tx.publicKey,
    }
}

/**
 * The error for a stored key of an algorithm the signing scheme only
 * recognises and cannot sign with, such as ECDSA.
 */
const unsupportedKeyError = (keyId: string, algorithm: SigningAlgorithm) => ({
    error: 'unsupported_key',
    error_description: `Key ${keyId} is an ${algorithm} key, which Wallet Gateway cannot sign with.`,
})

export class InternalSigningDriver implements SigningDriverInterface<'sub'> {
    private store: SigningDriverStore

    public partyMode = PartyMode.EXTERNAL
    public signingProvider = SigningProvider.WALLET_KERNEL
    public label = 'Wallet Gateway (development only)'
    public signingAlgorithms: readonly KeyAlgorithm[] = [
        'ed25519',
        'ml-dsa-65',
    ] satisfies readonly LocalSigningAlgorithm[]
    public requiredClaims = ['sub'] as const

    constructor(store: SigningDriverStore) {
        this.store = store
    }

    public controller = ({ sub: userId }: ClaimsFor<'sub'>) =>
        buildController({
            signTransaction: async (
                params: SignTransactionParams
            ): Promise<SignTransactionResult> => {
                // TODO: validate transaction here
                if (!params.keyIdentifier.publicKey) {
                    return Promise.resolve({
                        error: 'key_not_found',
                        error_description:
                            'The provided key identifier must include a publicKey.',
                    })
                }

                // The store matches public keys exactly and holds them as SPKI, while callers may
                // pass raw or SPKI.
                let publicKey: string
                try {
                    publicKey = toSpkiPublicKey(params.keyIdentifier.publicKey)
                } catch (error) {
                    return {
                        error: 'bad_arguments',
                        error_description: (error as Error).message,
                    }
                }

                const key = await this.store.getSigningKeyByPublicKey(publicKey)

                if (key?.privateKey && userId) {
                    const algorithm = signingAlgorithmOf(key.publicKey)
                    if (!isLocalSigningAlgorithm(algorithm)) {
                        return unsupportedKeyError(key.id, algorithm)
                    }
                    const txId = globalThis.crypto.randomUUID()
                    const signature = await signingScheme(
                        algorithm
                    ).signTransactionHash(params.txHash, key.privateKey)

                    const now = new Date()
                    const internalTransaction: SigningTransaction = {
                        id: txId,
                        hash: params.txHash,
                        signature,
                        publicKey: key.publicKey,
                        createdAt: now,
                        status: 'signed',
                        updatedAt: now,
                        signedAt: now,
                    }

                    await this.store.setSigningTransaction(
                        userId,
                        internalTransaction
                    )

                    return Promise.resolve({
                        txId,
                        status: 'signed',
                        signature,
                    } as SignTransactionResult)
                } else {
                    if (!userId) {
                        return Promise.resolve({
                            error: 'userId_not_found',
                            error_description:
                                'User ID is required for all signing operations.',
                        })
                    }
                    return Promise.resolve({
                        error: 'key_not_found',
                        error_description:
                            'The provided public key does not exist in the signing.',
                    })
                }
            },

            signMessage: async (
                params: SignMessageParams
            ): Promise<SignMessageResult> => {
                if (params.message.length === 0) {
                    return {
                        error: 'bad_arguments',
                        error_description:
                            'A non-empty message is required to sign with Wallet Gateway.',
                    }
                }
                if (!params.keyIdentifier?.publicKey) {
                    return Promise.resolve({
                        error: 'key_not_found',
                        error_description:
                            'The provided key identifier must include a publicKey.',
                    })
                }

                let publicKey: string
                try {
                    publicKey = toSpkiPublicKey(params.keyIdentifier.publicKey)
                } catch (error) {
                    return {
                        error: 'bad_arguments',
                        error_description: (error as Error).message,
                    }
                }

                const key = await this.store.getSigningKeyByPublicKey(publicKey)
                if (!key?.privateKey) {
                    return Promise.resolve({
                        error: 'key_not_found',
                        error_description:
                            'The provided key identifier must include a privateKey.',
                    })
                }
                const algorithm = signingAlgorithmOf(key.publicKey)
                if (!isLocalSigningAlgorithm(algorithm)) {
                    return unsupportedKeyError(key.id, algorithm)
                }
                return {
                    status: 'signed',
                    signature: await signingScheme(algorithm).signMessage(
                        params.message,
                        key.privateKey
                    ),
                }
            },

            getTransaction: async (
                params: GetTransactionParams
            ): Promise<GetTransactionResult> => {
                if (!userId) {
                    return Promise.resolve({
                        error: 'userId_not_found',
                        error_description:
                            'User ID is required for all signing operations.',
                    })
                }

                const storedTx = await this.store.getSigningTransaction(
                    userId,
                    params.txId
                )
                if (storedTx) {
                    return {
                        txId: storedTx.id,
                        status: storedTx.status,
                        signature: storedTx.signature || '',
                        publicKey: storedTx.publicKey,
                    }
                }
                return Promise.resolve({
                    error: 'transaction_not_found',
                    error_description:
                        'The requested transaction does not exist.',
                })
            },

            getTransactions: async (
                params: GetTransactionsParams
            ): Promise<GetTransactionsResult> => {
                if (!userId) {
                    return Promise.resolve({
                        error: 'userId_not_found',
                        error_description:
                            'User ID is required for all signing operations.',
                    })
                }

                if (params.publicKeys || params.txIds) {
                    let publicKeys: string[]
                    try {
                        publicKeys = (params.publicKeys ?? []).map(
                            toSpkiPublicKey
                        )
                    } catch (error) {
                        return {
                            error: 'bad_arguments',
                            error_description: (error as Error).message,
                        }
                    }

                    const transactions =
                        await this.store.listSigningTransactionsByTxIdsAndPublicKeys(
                            params.txIds || [],
                            publicKeys
                        )

                    return Promise.resolve({
                        transactions: transactions.map(
                            (tx: SigningTransaction) =>
                                convertInternalTransaction({
                                    ...tx,
                                    signature: tx.signature || 'signed',
                                    createdAt: new Date(tx.createdAt),
                                })
                        ),
                    })
                } else {
                    return Promise.resolve({
                        error: 'bad_arguments',
                        error_description:
                            'either public key or txIds must be supplied',
                    })
                }
            },

            getKeys: async (): Promise<GetKeysResult> => {
                if (!userId) {
                    return Promise.resolve({
                        error: 'userId_not_found',
                        error_description:
                            'User ID is required for all signing operations.',
                    })
                }

                const keys = await this.store.listSigningKeys(userId)
                if (keys.length > 0) {
                    return Promise.resolve({
                        keys: Array.from(keys).map((key) => ({
                            id: key.id,
                            name: key.name,
                            publicKey: key.publicKey,
                        })),
                    } as GetKeysResult)
                }

                return Promise.resolve({
                    keys: [],
                })
            },
            createKey: async (
                params: CreateKeyParams
            ): Promise<CreateKeyResult> => {
                if (!userId) {
                    return Promise.resolve({
                        error: 'userId_not_found',
                        error_description:
                            'User ID is required for all signing operations.',
                    })
                }

                const { signingAlgorithm } = params
                // signingAlgorithms is a subset of LocalSigningAlgorithm, so
                // isLocalSigningAlgorithm only narrows the type for signingScheme.
                if (
                    !supportsSigningAlgorithm(this, signingAlgorithm) ||
                    !isLocalSigningAlgorithm(signingAlgorithm)
                ) {
                    return {
                        error: 'bad_arguments',
                        error_description: `Wallet Gateway cannot create ${signingAlgorithm} keys. Supported signing algorithms: ${this.signingAlgorithms.join(', ')}.`,
                    }
                }

                const { publicKey, privateKey } =
                    await signingScheme(signingAlgorithm).createKeyPair()
                const id = globalThis.crypto.randomUUID()

                const now = new Date()
                const internalKey: SigningKey = {
                    id,
                    name: params.name,
                    publicKey,
                    privateKey,
                    createdAt: now,
                    updatedAt: now,
                }

                await this.store.setSigningKey(userId, internalKey)

                return {
                    id,
                    publicKey,
                    name: params.name,
                }
            },

            getConfiguration: async (): Promise<GetConfigurationResult> =>
                Promise.resolve({} as GetConfigurationResult),
            setConfiguration: async (
                params: SetConfigurationParams
            ): Promise<SetConfigurationResult> =>
                Promise.resolve({} as SetConfigurationResult),

            // TODO: implement subscribeTransactions - we will need to figure out how to handle subscriptions
            // when the controller is not running in a server context
            subscribeTransactions: async (
                params: SubscribeTransactionsParams
            ): Promise<SubscribeTransactionsResult> =>
                Promise.resolve({} as SubscribeTransactionsResult),
        })
}
