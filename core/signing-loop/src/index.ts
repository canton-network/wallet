// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    buildController,
    type ClaimsFor,
    type CreateKeyParams,
    type CreateKeyResult,
    type Error as SigningError,
    type GetKeysResult,
    type GetTransactionParams,
    type GetTransactionResult,
    type LinkStatus,
    PartyMode,
    type SigningDriverInterface,
    SigningProvider,
    type SignTransactionParams,
    type SignTransactionResult,
    type SubscribeTransactionsResult,
    type Transaction,
} from '@canton-network/core-signing-lib'
import { ed25519RawPublicKey } from '@canton-network/core-signing-scheme'

import {
    LoopClient,
    type LoopClientConfig,
    type LoopLink,
    type LoopRequest,
} from './loop.ts'

export type LoopConfig = LoopClientConfig

const notSupported: SigningError = {
    error: 'not_allowed',
    error_description: 'Not supported by Loop',
}

const LINK_CODE = /^LOOP-[A-Z2-7]{4}-[A-Z2-7]{4}$/i

const malformedCode: SigningError = {
    error: 'invalid_code',
    error_description: 'A Loop code looks like LOOP-AB2C-DE34',
}

const isError = (value: object): value is SigningError => 'error' in value

// A linked user who has used all their keys approves more on the link page, which gives no code
function toLinkStatus(link: LoopLink): LinkStatus {
    if (link.linked && link.key_available) return { status: 'linked' }
    return {
        status: 'not-linked',
        linkUrl: link.link_url,
        acceptsCode: !link.linked && link.accepts_code,
    }
}

// signed without a signature is reported as pending so the gateway asks again with getTransaction
function toTransaction({
    tx_id,
    status,
    public_key,
    signature,
}: LoopRequest): Transaction {
    const delivered = status === 'signed' && !!signature
    return {
        txId: tx_id,
        status: status === 'signed' && !delivered ? 'pending' : status,
        ...(public_key !== undefined && { publicKey: public_key }),
        ...(delivered && { signature }),
    }
}

export default class LoopSigningDriver implements SigningDriverInterface<
    'sub' | 'iss'
> {
    private client: LoopClient

    constructor(config: LoopConfig) {
        this.client = new LoopClient(config)
    }

    public partyMode = PartyMode.EXTERNAL
    public requiredClaims = ['sub', 'iss'] as const
    public signingProvider = SigningProvider.LOOP
    public label = 'Loop'

    public status = async ({
        sub,
        iss,
    }: ClaimsFor<'sub' | 'iss'>): Promise<LinkStatus | SigningError> => {
        const link = await this.client.getLink(sub, iss)
        return isError(link) ? link : toLinkStatus(link)
    }

    public connect = async (
        { sub, iss }: ClaimsFor<'sub' | 'iss'>,
        code: string
    ): Promise<LinkStatus | SigningError> => {
        const link = await this.client.getLink(sub, iss)
        if (isError(link)) return link
        if (link.linked) return toLinkStatus(link)
        if (!link.accepts_code) return notSupported

        // Loop reads a key name as a code only if it looks like one
        const name = code.trim()
        if (!LINK_CODE.test(name)) return malformedCode
        const result = await this.client.createKey(sub, iss, name)
        if (!isError(result)) return { status: 'linked' }
        return result.error === 'linked'
            ? { status: 'linked', message: result.error_description }
            : result
    }

    public controller = ({ sub, iss }: ClaimsFor<'sub' | 'iss'>) =>
        buildController({
            createKey: async ({
                name,
            }: CreateKeyParams): Promise<CreateKeyResult> => {
                const key = await this.client.createKey(sub, iss, name)
                if (isError(key)) return key
                return { id: key.id, name: key.name, publicKey: key.public_key }
            },

            getKeys: async (): Promise<GetKeysResult> => {
                const keys = await this.client.getKeys(sub, iss)
                if (isError(keys)) return keys
                return {
                    keys: keys.map((key) => ({
                        id: key.id,
                        name: key.name,
                        publicKey: key.public_key,
                    })),
                }
            },

            signTransaction: async ({
                tx,
                txHash,
                keyIdentifier,
            }: SignTransactionParams): Promise<SignTransactionResult> => {
                if (!keyIdentifier.publicKey) {
                    return {
                        error: 'invalid_request',
                        error_description: 'Missing public key',
                    }
                }
                let publicKey: string
                try {
                    publicKey = ed25519RawPublicKey(keyIdentifier.publicKey)
                } catch (error) {
                    return {
                        error: 'invalid_request',
                        error_description: (error as Error).message,
                    }
                }
                const request = await this.client.createRequest({
                    subject: sub,
                    issuer: iss,
                    public_key: publicKey,
                    tx,
                    tx_hash: txHash,
                })
                if (isError(request)) return request
                return toTransaction(request)
            },

            getTransaction: async ({
                txId,
            }: GetTransactionParams): Promise<GetTransactionResult> => {
                const request = await this.client.getRequest(sub, iss, txId)
                if (isError(request)) return request
                return toTransaction(request)
            },

            signMessage: async () => notSupported,
            getTransactions: async () => notSupported,
            getConfiguration: async () => notSupported,
            setConfiguration: async () => notSupported,
            subscribeTransactions: async () =>
                ({}) as SubscribeTransactionsResult,
        })
}
