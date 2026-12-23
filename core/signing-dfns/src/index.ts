// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    buildController,
    PartyMode,
    type SigningDriverInterface,
    SigningProvider,
    type SignMessageResult,
    type KeyAlgorithm,
    supportsSigningAlgorithm,
} from '@canton-network/core-signing-lib'
import type {
    SignTransactionParams,
    SignTransactionResult,
    SignMessageParams,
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
} from '@canton-network/core-signing-lib'
import {
    ed25519RawPublicKey,
    toSpkiPublicKey,
} from '@canton-network/core-signing-scheme'
import _ from 'lodash'
import { z } from 'zod'

import {
    DfnsHandler,
    type DfnsCredentials,
    type DfnsSignature,
} from './dfns.ts'

export type { DfnsCredentials, DfnsKey, DfnsSignature } from './dfns.ts'
export { DfnsHandler } from './dfns.ts'

export interface DfnsConfig {
    orgId: string
    baseUrl: string
    credentials: DfnsCredentials
}

const DfnsCredentialsSchema = z.object({
    credId: z.string().min(1),
    privateKey: z.string().min(1),
    authToken: z.string().min(1),
})

const DfnsConfigSchema = z.object({
    orgId: z.string().min(1),
    baseUrl: z.url(),
    credentials: DfnsCredentialsSchema,
})

const createDfnsHandler = (config: DfnsConfig): DfnsHandler =>
    new DfnsHandler(config.orgId, config.baseUrl, config.credentials)

function toTransaction(sig: DfnsSignature, publicKey?: string): Transaction {
    const tx: Transaction = {
        txId: sig.id,
        status: sig.status,
    }
    if (sig.signature) tx.signature = sig.signature
    if (publicKey) tx.publicKey = toSpkiPublicKey(publicKey)
    if (sig.failureReason) tx.failureReason = sig.failureReason
    return tx
}

export default class DfnsSigningDriver implements SigningDriverInterface {
    private dfns: DfnsHandler
    private config: DfnsConfig

    constructor(config: DfnsConfig) {
        this.config = config
        this.dfns = createDfnsHandler(config)
    }

    public partyMode = PartyMode.EXTERNAL
    public signingProvider = SigningProvider.DFNS
    public label = 'DFNS'
    public signingAlgorithms: readonly KeyAlgorithm[] = ['ed25519']
    public requiredClaims = []

    /**
     * Finds the Dfns key for a key identifier. Returns its public key raw, as Dfns
     * stores it, so signing reports the same key as polling the transaction,
     * whatever format the caller passed.
     */
    private async resolveKey(keyIdentifier: {
        id?: string
        publicKey?: string
    }): Promise<{ id: string; publicKey?: string } | undefined> {
        if (keyIdentifier.id) {
            return {
                id: keyIdentifier.id,
                publicKey: keyIdentifier.publicKey
                    ? ed25519RawPublicKey(keyIdentifier.publicKey)
                    : undefined,
            }
        }
        if (!keyIdentifier.publicKey) return undefined

        const key = await this.dfns.findKeyByPublicKey(
            ed25519RawPublicKey(keyIdentifier.publicKey)
        )
        return key && { id: key.id, publicKey: key.publicKey }
    }

    public controller = () =>
        buildController({
            signTransaction: async (
                params: SignTransactionParams
            ): Promise<SignTransactionResult> => {
                try {
                    const key = await this.resolveKey(params.keyIdentifier)
                    if (!key) {
                        return {
                            error: 'key_not_found',
                            error_description:
                                'No Dfns key found for the provided key identifier.',
                        }
                    }

                    if (!params.txHash) {
                        return {
                            error: 'bad_arguments',
                            error_description:
                                'txHash is required to sign with Dfns.',
                        }
                    }

                    const sig = await this.dfns.signHash(
                        key.id,
                        params.txHash,
                        params.internalTxId
                    )

                    return toTransaction(sig, key.publicKey)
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
                    const sig = await this.dfns.findSignature(params.txId)
                    if (!sig) {
                        return {
                            error: 'transaction_not_found',
                            error_description:
                                'The requested signature does not exist.',
                        }
                    }
                    const key = await this.dfns.getKey(sig.keyId)
                    return toTransaction(sig, key?.publicKey)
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
                if (!params.publicKeys && !params.txIds) {
                    return {
                        error: 'bad_arguments',
                        error_description:
                            'Either publicKeys or txIds must be provided.',
                    }
                }

                try {
                    const txIds = new Set(params.txIds || [])
                    const publicKeys = new Set(
                        params.publicKeys?.map(ed25519RawPublicKey)
                    )
                    const transactions: Transaction[] = []

                    for await (const key of this.dfns.iterateKeys()) {
                        if (
                            params.publicKeys &&
                            !publicKeys.has(key.publicKey)
                        ) {
                            continue
                        }

                        for await (const sig of this.dfns.listSignatures(
                            key.id
                        )) {
                            if (params.txIds && !txIds.has(sig.id)) continue
                            transactions.push(toTransaction(sig, key.publicKey))

                            if (
                                params.txIds &&
                                !params.publicKeys &&
                                transactions.length === txIds.size
                            ) {
                                return { transactions }
                            }
                        }
                    }

                    return { transactions }
                } catch (error) {
                    return {
                        error: 'fetch_error',
                        error_description: (error as Error).message,
                    }
                }
            },

            getKeys: async (): Promise<GetKeysResult> => {
                try {
                    const keys = await this.dfns.listKeys()
                    return {
                        keys: keys.map((k) => ({
                            id: k.id,
                            name: k.name,
                            publicKey: toSpkiPublicKey(k.publicKey),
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
                        error_description: `DFNS cannot create ${params.signingAlgorithm} keys. Supported signing algorithms: ${this.signingAlgorithms.join(', ')}.`,
                    }
                }

                try {
                    const key = await this.dfns.createKey(params.name)
                    return {
                        id: key.id,
                        name: key.name,
                        publicKey: toSpkiPublicKey(key.publicKey),
                    }
                } catch (error) {
                    return {
                        error: 'creation_error',
                        error_description: (error as Error).message,
                    }
                }
            },

            getConfiguration: async (): Promise<GetConfigurationResult> => ({
                orgId: this.config.orgId,
                baseUrl: this.config.baseUrl,
                credentials: this.config.credentials,
            }),

            setConfiguration: async (
                params: SetConfigurationParams
            ): Promise<SetConfigurationResult> => {
                const validated = DfnsConfigSchema.safeParse(params)
                if (!validated.success) {
                    return {
                        error: 'bad_arguments',
                        error_description: validated.error.message,
                    }
                }

                const newConfig: DfnsConfig = {
                    orgId: validated.data.orgId,
                    baseUrl: validated.data.baseUrl,
                    credentials: validated.data.credentials,
                }

                if (!_.isEqual(newConfig, this.config)) {
                    this.config = newConfig
                    this.dfns = createDfnsHandler(this.config)
                }

                return params
            },

            // TODO remove comment below and write a test once / if ever implemented
            // v8 ignore next -- @preserve
            subscribeTransactions: async (
                _params: SubscribeTransactionsParams
            ): Promise<SubscribeTransactionsResult> => {
                return Promise.resolve({} as SubscribeTransactionsResult)
            },
            signMessage: async (
                params: SignMessageParams
            ): Promise<SignMessageResult> => {
                try {
                    if (params.message.length === 0) {
                        return {
                            error: 'bad_arguments',
                            error_description:
                                'A non-empty message is required to sign with Dfns.',
                        }
                    }

                    const key = await this.resolveKey(params.keyIdentifier)
                    if (!key) {
                        return {
                            error: 'key_not_found',
                            error_description:
                                'No Dfns key found for the provided key identifier.',
                        }
                    }

                    const signingResult = await this.dfns.signMessage(
                        key.id,
                        params.message,
                        params.internalTxId
                    )
                    return {
                        txId: signingResult.id,
                        status: signingResult.status,
                        ...(signingResult.signature && {
                            signature: signingResult.signature,
                        }),
                        ...(signingResult.failureReason && {
                            failureReason: signingResult.failureReason,
                        }),
                    }
                } catch (error) {
                    return {
                        error: 'signing_error',
                        error_description: (error as Error).message,
                    }
                }
            },
        })
}
