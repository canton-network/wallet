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
} from '@canton-network/core-signing-lib'
import {
    signTransactionHash,
    signMessage,
    createKeyPair,
    ed25519RawPublicKey,
} from '@canton-network/core-signing-scheme'

/**
 * A store that can scope its lookups to one user, such as the SQL store.
 * Declared structurally to keep core-wallet-auth out of this package's runtime
 * dependencies.
 */
interface UserScopableStore extends SigningDriverStore {
    authContext?: { userId: string } | undefined
    withAuthContext(context: {
        userId: string
        accessToken: string
    }): SigningDriverStore
}

const isUserScopable = (
    store: SigningDriverStore
): store is UserScopableStore =>
    typeof (store as Partial<UserScopableStore>).withAuthContext === 'function'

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

export class InternalSigningDriver implements SigningDriverInterface<'sub'> {
    private store: SigningDriverStore

    public partyMode = PartyMode.EXTERNAL
    public signingProvider = SigningProvider.WALLET_KERNEL
    public label = 'Wallet Gateway (development only)'
    public requiredClaims = ['sub'] as const

    constructor(store: SigningDriverStore) {
        this.store = store
    }

    /**
     * The store, scoped to the user when it supports it, so lookups by public
     * key or transaction ID only find that user's keys and transactions.
     */
    private storeFor(userId: string): SigningDriverStore {
        if (
            !isUserScopable(this.store) ||
            this.store.authContext?.userId === userId
        ) {
            return this.store
        }
        return this.store.withAuthContext({ userId, accessToken: '' })
    }

    public controller = ({ sub: userId }: ClaimsFor<'sub'>) => {
        const store = this.storeFor(userId)
        return buildController({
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

                // The store matches public keys exactly and holds them raw, while callers may pass
                // raw or SPKI.
                // TODO: convert with toSpkiPublicKey once stored keys are migrated to SPKI.
                let publicKey: string
                try {
                    publicKey = ed25519RawPublicKey(
                        params.keyIdentifier.publicKey
                    )
                } catch (error) {
                    return {
                        error: 'bad_arguments',
                        error_description: (error as Error).message,
                    }
                }

                const key = await store.getSigningKeyByPublicKey(publicKey)

                if (key?.privateKey && userId) {
                    const txId = globalThis.crypto.randomUUID()
                    const signature = signTransactionHash(
                        params.txHash,
                        key.privateKey
                    )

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

                    await store.setSigningTransaction(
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
                            'A non-empty message is required to sign with Wallet Kernel.',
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
                    publicKey = ed25519RawPublicKey(
                        params.keyIdentifier.publicKey
                    )
                } catch (error) {
                    return {
                        error: 'bad_arguments',
                        error_description: (error as Error).message,
                    }
                }

                const key = await store.getSigningKeyByPublicKey(publicKey)
                if (!key?.privateKey) {
                    return Promise.resolve({
                        error: 'key_not_found',
                        error_description:
                            'The provided key identifier must include a privateKey.',
                    })
                }
                return Promise.resolve({
                    status: 'signed',
                    signature: signMessage(params.message, key.privateKey),
                })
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

                const storedTx = await store.getSigningTransaction(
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
                            ed25519RawPublicKey
                        )
                    } catch (error) {
                        return {
                            error: 'bad_arguments',
                            error_description: (error as Error).message,
                        }
                    }

                    const transactions =
                        await store.listSigningTransactionsByTxIdsAndPublicKeys(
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

                const keys = await store.listSigningKeys(userId)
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

                const { publicKey, privateKey } = createKeyPair()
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

                await store.setSigningKey(userId, internalKey)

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
}
