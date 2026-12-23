// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    type Error as RpcError,
    isRpcError,
    type Key,
    type Methods,
    type KeyAlgorithm,
    type Transaction,
} from '@canton-network/core-signing-lib'
import {
    createKeyPair,
    signingAlgorithmOf,
    signingScheme,
    ed25519RawPublicKey,
    toSpkiPublicKey,
} from '@canton-network/core-signing-scheme'
import {
    StoreSql,
    connection,
    migrator,
} from '@canton-network/core-signing-store-sql'
import type { AuthContext } from '@canton-network/core-wallet-auth'
import nacl from 'tweetnacl'
import { expect, test, vi } from 'vitest'

// import request from 'supertest'
import { InternalSigningDriver } from './controller.ts'

const TEST_KEY_NAME = 'test-key-name'
const TEST_TRANSACTION = 'test-tx'
const TEST_TRANSACTION_HASH =
    '88beb0783e394f6128699bad42906374ab64197d260db05bb0cfeeb518ba3ac2'

const authContext: AuthContext = {
    userId: 'test-user-id',
    accessToken: 'test-access-token',
}

function assertNotRpcError<T>(value: T | RpcError): asserts value is T {
    if (isRpcError(value)) {
        throw new Error(
            `Expected a successful RPC result, got: ${value.error_description}`
        )
    }
}

interface TestValues {
    signingDriver: InternalSigningDriver
    key: Key
    controller: Methods
    store: StoreSql
}

const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve))

async function setupTest(
    keyName: string = TEST_KEY_NAME,
    signingAlgorithm: KeyAlgorithm = 'ed25519'
): Promise<TestValues> {
    const db = connection({
        connection: { type: 'memory' },
    })
    const umzug = migrator(db)
    const pending = await umzug.pending()
    if (pending.length > 0) {
        await umzug.up()
    }
    const store = new StoreSql(db, authContext)

    const signingDriver = new InternalSigningDriver(store)
    const controller = signingDriver.controller({ sub: authContext.userId })
    const key = await controller.createKey({ name: keyName, signingAlgorithm })
    assertNotRpcError(key)
    return {
        signingDriver,
        key,
        controller,
        store,
    }
}

test('key creation', async () => {
    const { controller, key } = await setupTest()
    expect(key.publicKey).toBe(toSpkiPublicKey(key.publicKey))
    expect(signingAlgorithmOf(key.publicKey)).toBe('ed25519')
    const keys = await controller.getKeys()
    assertNotRpcError(keys)
    expect(
        keys.keys?.find(
            (k: Key) => k.id === key.id && k.publicKey === key.publicKey
        )
    ).toBeDefined()
})

test('creates an ML-DSA-65 key and signs transactions with it', async () => {
    const { controller, key } = await setupTest(TEST_KEY_NAME, 'ml-dsa-65')
    expect(signingAlgorithmOf(key.publicKey)).toBe('ml-dsa-65')

    const tx = await controller.signTransaction({
        tx: TEST_TRANSACTION,
        txHash: TEST_TRANSACTION_HASH,
        keyIdentifier: { publicKey: key.publicKey },
    })

    assertNotRpcError(tx)
    expect(tx.status).toBe('signed')
    await expect(
        signingScheme('ml-dsa-65').verifySignedTxHash(
            TEST_TRANSACTION_HASH,
            key.publicKey,
            tx.signature ?? ''
        )
    ).resolves.toBe(true)
})

test.each(['ml-dsa-87', 'ecdsa-p256', 'rsa'])(
    'createKey returns bad_arguments and creates no key for %s',
    async (signingAlgorithm) => {
        const { controller } = await setupTest()

        const result = await controller.createKey({
            name: 'unsupported',
            signingAlgorithm: signingAlgorithm as KeyAlgorithm,
        })

        expect(result).toEqual({
            error: 'bad_arguments',
            error_description: `Wallet Gateway cannot create ${signingAlgorithm} keys. Supported signing algorithms: ed25519, ml-dsa-65.`,
        })
        const keys = await controller.getKeys()
        assertNotRpcError(keys)
        expect(keys.keys?.map((k) => k.name)).toEqual([TEST_KEY_NAME])
    }
)

test('transaction signature', async () => {
    const { controller, key } = await setupTest()
    const tx = await controller.signTransaction({
        tx: TEST_TRANSACTION,
        txHash: TEST_TRANSACTION_HASH,
        keyIdentifier: {
            publicKey: key.publicKey,
        },
    })

    assertNotRpcError(tx)
    expect(tx.status).toBe('signed')
    expect(tx.signature).toBeDefined()

    expect(
        nacl.sign.detached.verify(
            Buffer.from(TEST_TRANSACTION_HASH, 'base64'),
            Buffer.from(tx.signature || '', 'base64'),
            Buffer.from(ed25519RawPublicKey(key.publicKey), 'base64')
        )
    ).toBe(true)

    const transactionsByKey = await controller.getTransactions({
        publicKeys: [key.publicKey],
    })
    assertNotRpcError(transactionsByKey)
    expect(
        transactionsByKey.transactions?.find(
            (t: Transaction) => t.txId === tx.txId
        )
    ).toBeDefined()

    const transactionsById = await controller.getTransactions({
        txIds: [tx.txId],
    })
    assertNotRpcError(transactionsById)
    expect(
        transactionsById.transactions?.find(
            (t: Transaction) => t.txId === tx.txId
        )
    ).toBeDefined()
})

const TEST_MESSAGE = 'hello world'

test('signMessage signs a message with a stored key', async () => {
    const { controller, key } = await setupTest()

    const result = await controller.signMessage({
        message: TEST_MESSAGE,
        keyIdentifier: { publicKey: key.publicKey },
    })

    assertNotRpcError(result)
    expect(result.status).toBe('signed')
    if (!result.signature) {
        throw new Error('missing signature')
    }
    expect(
        nacl.sign.detached.verify(
            new TextEncoder().encode(TEST_MESSAGE),
            Buffer.from(result.signature, 'base64'),
            Buffer.from(ed25519RawPublicKey(key.publicKey), 'base64')
        )
    ).toBe(true)
})

test.each([
    ['SPKI', toSpkiPublicKey],
    ['raw', ed25519RawPublicKey],
])(
    'signs and finds transactions given a public key in %s form',
    async (_form, toForm) => {
        const { controller, key } = await setupTest()
        const keyIdentifier = { publicKey: toForm(key.publicKey) }

        const tx = await controller.signTransaction({
            tx: TEST_TRANSACTION,
            txHash: TEST_TRANSACTION_HASH,
            keyIdentifier,
        })
        assertNotRpcError(tx)
        expect(tx.status).toBe('signed')

        const message = await controller.signMessage({
            message: TEST_MESSAGE,
            keyIdentifier,
        })
        assertNotRpcError(message)
        expect(message.status).toBe('signed')

        for (const publicKey of [key.publicKey, keyIdentifier.publicKey]) {
            const transactions = await controller.getTransactions({
                publicKeys: [publicKey],
            })
            assertNotRpcError(transactions)
            expect(transactions.transactions?.map((t) => t.txId)).toContain(
                tx.txId
            )
        }
    }
)

test('signs with a stored ML-DSA-65 key', async () => {
    const { controller, store } = await setupTest()
    const scheme = signingScheme('ml-dsa-65')
    const mlDsa = await scheme.createKeyPair()
    const now = new Date()
    await store.setSigningKey(authContext.userId, {
        id: 'ml-dsa',
        name: 'ml-dsa',
        ...mlDsa,
        createdAt: now,
        updatedAt: now,
    })
    const keyIdentifier = { publicKey: mlDsa.publicKey }

    const tx = await controller.signTransaction({
        tx: TEST_TRANSACTION,
        txHash: TEST_TRANSACTION_HASH,
        keyIdentifier,
    })
    assertNotRpcError(tx)
    expect(tx.status).toBe('signed')
    expect(
        await scheme.verifySignedTxHash(
            TEST_TRANSACTION_HASH,
            mlDsa.publicKey,
            tx.signature ?? ''
        )
    ).toBe(true)

    const message = await controller.signMessage({
        message: TEST_MESSAGE,
        keyIdentifier,
    })
    assertNotRpcError(message)
    // verifySignedTxHash checks a signature over the bytes it is given, so it
    // also checks a message signature when given the message's UTF-8 bytes
    expect(
        await scheme.verifySignedTxHash(
            Buffer.from(TEST_MESSAGE, 'utf8').toString('base64'),
            mlDsa.publicKey,
            message.signature ?? ''
        )
    ).toBe(true)
})

test('signs with a key stored before the SPKI migration, given its raw or SPKI public key', async () => {
    const db = connection({ connection: { type: 'memory' } })
    const umzug = migrator(db)
    await umzug.up({ to: '003-alter-date-fields.js' })
    const store = new StoreSql(db, authContext)
    // As stored before: a raw public key and tweetnacl's 64-byte private key
    const legacy = createKeyPair()
    const now = new Date()
    await store.setSigningKey(authContext.userId, {
        id: 'legacy',
        name: 'legacy',
        ...legacy,
        createdAt: now,
        updatedAt: now,
    })

    await umzug.up()

    const controller = new InternalSigningDriver(store).controller({
        sub: authContext.userId,
    })
    for (const publicKey of [
        legacy.publicKey,
        toSpkiPublicKey(legacy.publicKey),
    ]) {
        const tx = await controller.signTransaction({
            tx: TEST_TRANSACTION,
            txHash: TEST_TRANSACTION_HASH,
            keyIdentifier: { publicKey },
        })
        assertNotRpcError(tx)
        expect(
            nacl.sign.detached.verify(
                Buffer.from(TEST_TRANSACTION_HASH, 'base64'),
                Buffer.from(tx.signature ?? '', 'base64'),
                Buffer.from(legacy.publicKey, 'base64')
            )
        ).toBe(true)
    }
})

test('returns unsupported_key for a stored ECDSA key', async () => {
    const { controller, store } = await setupTest()
    // A key the signing scheme recognises but cannot sign with
    const publicKey =
        'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEJOnYLrCwiPzjnvprHp9yEszNvQlfcO+HyThdAQwNDepImVNBeWlp2d3mPVF1Z2rHVlObdmhOxku7fx0yKluXYw=='
    const now = new Date()
    await store.setSigningKey(authContext.userId, {
        id: 'ecdsa',
        name: 'ecdsa',
        publicKey,
        privateKey: 'not-used',
        createdAt: now,
        updatedAt: now,
    })
    const keyIdentifier = { publicKey }

    const results = [
        await controller.signTransaction({
            tx: TEST_TRANSACTION,
            txHash: TEST_TRANSACTION_HASH,
            keyIdentifier,
        }),
        await controller.signMessage({ message: TEST_MESSAGE, keyIdentifier }),
    ]

    for (const result of results) {
        expect(result).toEqual({
            error: 'unsupported_key',
            error_description:
                'Key ecdsa is an ecdsa-p256 key, which Wallet Gateway cannot sign with.',
        })
    }
})

test('returns bad_arguments for a value that is not a public key', async () => {
    const { controller } = await setupTest()
    const keyIdentifier = { publicKey: 'not-a-key' }

    const results = [
        await controller.signTransaction({
            tx: TEST_TRANSACTION,
            txHash: TEST_TRANSACTION_HASH,
            keyIdentifier,
        }),
        await controller.signMessage({ message: TEST_MESSAGE, keyIdentifier }),
        await controller.getTransactions({ publicKeys: ['not-a-key'] }),
    ]

    for (const result of results) {
        expect(result).toMatchObject({ error: 'bad_arguments' })
    }
})

test('signMessage returns bad_arguments when the message is empty', async () => {
    const { controller, key } = await setupTest()

    const result = await controller.signMessage({
        message: '',
        keyIdentifier: { publicKey: key.publicKey },
    })

    expect(isRpcError(result)).toBe(true)
    if (isRpcError(result)) {
        expect(result.error).toBe('bad_arguments')
    }
})

test('signMessage returns key_not_found when the publicKey is missing', async () => {
    const { controller } = await setupTest()

    const result = await controller.signMessage({
        message: TEST_MESSAGE,
        keyIdentifier: { id: 'id not supported' },
    })

    expect(isRpcError(result)).toBe(true)
    if (isRpcError(result)) {
        expect(result.error).toBe('key_not_found')
    }
})

test('signMessage returns key_not_found when the key is unknown', async () => {
    const { controller } = await setupTest()
    const { publicKey } = createKeyPair()

    const result = await controller.signMessage({
        message: TEST_MESSAGE,
        keyIdentifier: { publicKey },
    })

    expect(isRpcError(result)).toBe(true)
    if (isRpcError(result)) {
        expect(result.error).toBe('key_not_found')
    }
})

test('signTransaction returns key_not_found when the publicKey is missing', async () => {
    const { controller } = await setupTest()

    const result = await controller.signTransaction({
        tx: TEST_TRANSACTION,
        txHash: TEST_TRANSACTION_HASH,
        keyIdentifier: { id: 'no-public-key' },
    })

    expect(isRpcError(result)).toBe(true)
    if (isRpcError(result)) {
        expect(result.error).toBe('key_not_found')
    }
})

test('signTransaction returns key_not_found when the key is unknown', async () => {
    const { controller } = await setupTest()
    const { publicKey } = createKeyPair()

    const result = await controller.signTransaction({
        tx: TEST_TRANSACTION,
        txHash: TEST_TRANSACTION_HASH,
        keyIdentifier: { publicKey },
    })

    expect(isRpcError(result)).toBe(true)
    if (isRpcError(result)) {
        expect(result.error).toBe('key_not_found')
    }
})

test('getTransaction returns a stored transaction', async () => {
    const { controller, key } = await setupTest()
    const tx = await controller.signTransaction({
        tx: TEST_TRANSACTION,
        txHash: TEST_TRANSACTION_HASH,
        keyIdentifier: { publicKey: key.publicKey },
    })
    assertNotRpcError(tx)

    const result = await controller.getTransaction({ txId: tx.txId })

    assertNotRpcError(result)
    expect(result.txId).toBe(tx.txId)
    expect(result.status).toBe('signed')
    expect(result.publicKey).toBe(key.publicKey)
})

test('signTransaction resolves only after the signature is persisted', async () => {
    const { controller, key, store } = await setupTest()
    const persist = store.setSigningTransaction.bind(store)
    const writeStarted = Promise.withResolvers<void>()
    const writeGate = Promise.withResolvers<void>()
    vi.spyOn(store, 'setSigningTransaction').mockImplementationOnce(
        async (userId, transaction) => {
            writeStarted.resolve()
            await writeGate.promise
            await persist(userId, transaction)
        }
    )

    let settled = false
    const signing = controller
        .signTransaction({
            tx: TEST_TRANSACTION,
            txHash: TEST_TRANSACTION_HASH,
            keyIdentifier: { publicKey: key.publicKey },
        })
        .finally(() => {
            settled = true
        })

    await writeStarted.promise
    await nextTurn()
    expect(settled).toBe(false)

    writeGate.resolve()
    const tx = await signing
    assertNotRpcError(tx)
    expect(tx.status).toBe('signed')

    const stored = await controller.getTransaction({ txId: tx.txId })
    assertNotRpcError(stored)
    expect(stored.status).toBe('signed')
    expect(stored.signature).toBe(tx.signature)
    expect(stored.publicKey).toBe(key.publicKey)
})

test('signTransaction does not return a signature when persistence fails', async () => {
    const { controller, key, store } = await setupTest()
    const writeError = new Error('write failed')
    vi.spyOn(store, 'setSigningTransaction').mockRejectedValueOnce(writeError)

    await expect(
        controller.signTransaction({
            tx: TEST_TRANSACTION,
            txHash: TEST_TRANSACTION_HASH,
            keyIdentifier: { publicKey: key.publicKey },
        })
    ).rejects.toBe(writeError)
})

test('getTransaction returns transaction_not_found for an unknown id', async () => {
    const { controller } = await setupTest()

    const result = await controller.getTransaction({
        txId: 'does-not-exist',
    })

    expect(isRpcError(result)).toBe(true)
    if (isRpcError(result)) {
        expect(result.error).toBe('transaction_not_found')
    }
})

test('getTransactions returns bad_arguments when no filter is supplied', async () => {
    const { controller } = await setupTest()

    const result = await controller.getTransactions({})

    expect(isRpcError(result)).toBe(true)
    if (isRpcError(result)) {
        expect(result.error).toBe('bad_arguments')
    }
})

test('getConfiguration, setConfiguration and subscribeTransactions return empty results', async () => {
    const { controller } = await setupTest()

    expect(await controller.getConfiguration()).toEqual({})
    expect(await controller.setConfiguration({})).toEqual({})
    expect(await controller.subscribeTransactions({ txIds: [] })).toEqual({})
})
