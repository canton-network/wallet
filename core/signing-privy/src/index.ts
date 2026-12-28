// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { createHash } from 'node:crypto'

import {
    buildController,
    type ClaimsFor,
    isRpcError,
    type Methods,
    PartyMode,
    type SigningDriverInterface,
    type SigningDriverStore,
    SigningProvider,
    type SigningTransaction,
    type Transaction,
} from '@canton-network/core-signing-lib'
import { ed25519RawPublicKey } from '@canton-network/core-signing-scheme'
import {
    privySigningDriverMethods,
    type PrivyNodeClient,
    type PrivySigningDriverMethods,
    type PrivySigningDriverPolicy,
} from '@fairmint/canton-privy-sdk/privy-node'
import { PrivyClient } from '@privy-io/node'

export interface PrivyConfig {
    /** Privy app ID */
    appId: string
    /** Privy app secret */
    appSecret: string
    /**
     * The Wallet Gateway's Privy authorization private key: base64 PKCS#8
     * P-256, as the Privy dashboard gives it. It owns every key the driver
     * creates.
     */
    authorizationKey: string
    /**
     * The participant that hosts the Wallet Gateway's parties
     * (`name::1220…`). The driver signs a party's topology only for this
     * participant.
     */
    participantId: string
    /** The Privy policy IDs every key gets, and every key must carry */
    privyPolicyIds: string[]
}

/**
 * The SDK user ID of a Wallet Gateway subject. The `sub` comes from any
 * identity provider, and the SDK reads `did:privy:alice` and `alice` as one
 * Privy user, so the raw `sub` could give two subjects one set of keys. The
 * hash keeps every distinct `sub` apart.
 */
function gatewayUserId(sub: string): string {
    const digest = createHash('sha256').update(sub, 'utf8').digest('hex')
    return `wallet-gateway-sub:${digest}`
}

function toTransaction(tx: SigningTransaction): Transaction {
    return {
        txId: tx.id,
        status: tx.status,
        publicKey: tx.publicKey,
        ...(tx.signature !== undefined && { signature: tx.signature }),
    }
}

const TRANSACTION_NOT_FOUND = {
    error: 'transaction_not_found',
    error_description: 'The requested transaction does not exist.',
}

export default class PrivySigningDriver implements SigningDriverInterface<'sub'> {
    public partyMode = PartyMode.EXTERNAL
    public signingProvider = SigningProvider.PRIVY
    public label = 'Privy'
    public requiredClaims = ['sub'] as const

    private readonly policy: PrivySigningDriverPolicy

    constructor(
        private readonly config: PrivyConfig,
        private readonly store: SigningDriverStore,
        private readonly client: PrivyNodeClient = new PrivyClient({
            appId: config.appId,
            appSecret: config.appSecret,
        })
    ) {
        // The Wallet Gateway decides what is signed, by the user's approval or
        // an API key, so this allows whatever passed the SDK's own checks
        // (hash, party, participant)
        this.policy = {
            id: 'wallet-gateway',
            privyPolicyIds: config.privyPolicyIds as [string, ...string[]],
            authorize: async () => ({
                allow: true,
                decisionId: crypto.randomUUID(),
            }),
        }
        // The SDK checks the configuration when it builds a user's methods.
        // Build some now, so a bad value fails here and not on a user's call.
        this.methodsFor('configuration-check')
    }

    private methodsFor(sub: string): PrivySigningDriverMethods {
        return privySigningDriverMethods({
            client: this.client,
            authorizationKey: this.config.authorizationKey,
            policy: this.policy,
            participantId: this.config.participantId,
            userId: gatewayUserId(sub),
        })
    }

    public controller = ({ sub }: ClaimsFor<'sub'>): Methods => {
        const methods = this.methodsFor(sub)

        return buildController({
            ...methods,

            // Privy keeps no signatures, and the Wallet Gateway reads the
            // signature back with getTransaction before it executes
            signTransaction: async (params) => {
                const result = await methods.signTransaction(params)
                if (isRpcError(result)) {
                    return result
                }
                const { txId, status, signature, publicKey } = result
                if (!signature || !publicKey) {
                    return {
                        error: 'signing_error',
                        error_description:
                            'The Privy wallet is owned by a key quorum, which the Privy signing provider does not support.',
                    }
                }
                const now = new Date()
                await this.store.setSigningTransaction(sub, {
                    id: txId,
                    hash: params.txHash,
                    signature,
                    publicKey,
                    status,
                    createdAt: now,
                    updatedAt: now,
                    signedAt: now,
                })
                return result
            },

            getTransaction: async ({ txId }) => {
                const tx = await this.store.getSigningTransaction(sub, txId)
                return tx ? toTransaction(tx) : TRANSACTION_NOT_FOUND
            },

            getTransactions: async ({ txIds, publicKeys }) => {
                if (!txIds && !publicKeys) {
                    return {
                        error: 'bad_arguments',
                        error_description:
                            'either public key or txIds must be supplied',
                    }
                }
                let keys: string[] | undefined
                try {
                    keys = publicKeys?.map(ed25519RawPublicKey)
                } catch (error) {
                    return {
                        error: 'bad_arguments',
                        error_description: (error as Error).message,
                    }
                }
                // The store's own lookup by ID and key covers every user
                const transactions =
                    await this.store.listSigningTransactions(sub)
                return {
                    transactions: transactions
                        .filter(
                            ({ id, publicKey }) =>
                                txIds?.includes(id) || keys?.includes(publicKey)
                        )
                        .map(toTransaction),
                }
            },

            subscribeTransactions: async ({ txIds: [txId = ''] }) => {
                const tx = await this.store.getSigningTransaction(sub, txId)
                return tx
                    ? toTransaction(tx)
                    : {
                          txId,
                          status: 'failed',
                          failureReason:
                              TRANSACTION_NOT_FOUND.error_description,
                      }
            },

            signMessage: async () => ({
                error: 'not_allowed',
                error_description:
                    'Signing messages is not supported by the Privy signing provider.',
            }),
        })
    }
}
