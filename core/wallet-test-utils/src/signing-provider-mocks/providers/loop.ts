// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { randomUUID } from 'node:crypto'

import {
    createMockEd25519KeyPair,
    type MockEd25519KeyPair,
    signMultiHashBase64,
} from '../crypto.ts'
import type { SigningProviderMockRoute } from '../server.ts'
import { createMockTxStore } from '../tx-store.ts'

type SigningStatus = 'pending' | 'signed' | 'rejected' | 'failed'

const API_PATH = '/api/v1/gateway-signer'

interface LoopMockKey {
    id: string
    name: string
    subject: string
    issuer: string
    key: MockEd25519KeyPair
}

interface LoopMockRequest {
    txId: string
    status: SigningStatus
    txHash: string
    key: LoopMockKey
}

interface CreateKeyBody {
    subject: string
    issuer: string
    name: string
}

interface CreateRequestBody {
    subject: string
    issuer: string
    public_key: string
    tx: string
    tx_hash: string
}

interface SetTransactionStateBody {
    txId?: string
    status?: SigningStatus
}

const forbidden = {
    status: 403,
    body: { error: 'forbidden', error_description: 'Forbidden' },
}

function keyResponse(key: LoopMockKey) {
    return { id: key.id, name: key.name, public_key: key.key.publicKeyBase64 }
}

function requestResponse(request: LoopMockRequest) {
    return {
        tx_id: request.txId,
        status: request.status,
        public_key: request.key.key.publicKeyBase64,
        ...(request.status === 'signed' && {
            signature: signMultiHashBase64(request.txHash, request.key.key),
        }),
    }
}

export function createLoopMockProvider(): SigningProviderMockRoute[] {
    const keys: LoopMockKey[] = []
    const txStore = createMockTxStore<LoopMockRequest>((tx) => tx.txId)

    const routes: SigningProviderMockRoute[] = [
        {
            method: 'POST',
            path: `${API_PATH}/keys`,
            handler: ({ body }) => {
                const { subject, issuer, name } = body as CreateKeyBody
                let key = keys.find(
                    (k) =>
                        k.subject === subject &&
                        k.issuer === issuer &&
                        k.name === name
                )
                if (!key) {
                    key = {
                        id: randomUUID(),
                        name,
                        subject,
                        issuer,
                        key: createMockEd25519KeyPair(),
                    }
                    keys.push(key)
                }
                return { body: keyResponse(key) }
            },
        },
        {
            method: 'GET',
            path: `${API_PATH}/keys`,
            handler: ({ query }) => ({
                body: {
                    keys: keys
                        .filter(
                            (key) =>
                                key.subject === query.get('subject') &&
                                key.issuer === query.get('issuer')
                        )
                        .map(keyResponse),
                },
            }),
        },
        {
            method: 'POST',
            path: `${API_PATH}/requests`,
            handler: ({ body }) => {
                const parsed = body as CreateRequestBody
                const key = keys.find(
                    (k) => k.key.publicKeyBase64 === parsed.public_key
                )
                if (
                    !key ||
                    key.subject !== parsed.subject ||
                    key.issuer !== parsed.issuer
                ) {
                    return forbidden
                }

                const existing = txStore
                    .list()
                    .find(
                        (tx) =>
                            tx.key === key &&
                            tx.txHash === parsed.tx_hash &&
                            (tx.status === 'pending' || tx.status === 'signed')
                    )
                const tx =
                    existing ??
                    txStore.save({
                        txId: randomUUID(),
                        status: 'pending',
                        txHash: parsed.tx_hash,
                        key,
                    })

                return { body: { tx_id: tx.txId, status: tx.status } }
            },
        },
        {
            method: 'GET',
            path: `${API_PATH}/requests/:txId`,
            handler: ({ pathParams, query }) => {
                const tx = txStore.get(pathParams.txId)
                if (
                    !tx ||
                    tx.key.subject !== query.get('subject') ||
                    tx.key.issuer !== query.get('issuer')
                ) {
                    return forbidden
                }
                return { body: requestResponse(tx) }
            },
        },
        {
            method: 'POST',
            path: '/_admin/setTransactionState',
            handler: ({ body }) => {
                const { txId, status } = body as SetTransactionStateBody
                if (!txId) {
                    return {
                        status: 400,
                        body: {
                            error: 'missing_tx_id',
                        },
                    }
                }

                const nextTx = txStore.setState(txId, (existing) => ({
                    ...existing,
                    status: status ?? 'pending',
                }))
                if (!nextTx) {
                    return {
                        status: 404,
                        body: {
                            error: 'tx_not_found',
                            txId,
                        },
                    }
                }

                return { body: requestResponse(nextTx) }
            },
        },
    ]

    return routes
}
