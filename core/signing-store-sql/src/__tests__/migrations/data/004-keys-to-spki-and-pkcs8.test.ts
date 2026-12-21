// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    createKeyPair,
    signingScheme,
    toPkcs8PrivateKey,
    toSpkiPublicKey,
} from '@canton-network/core-signing-scheme'
import { type Kysely, sql } from 'kysely'
import { expect, test } from 'vitest'

import { down, up } from '../../../migrations/004-keys-to-spki-and-pkcs8.ts'
import type { DB } from '../../../schema.ts'
import {
    forEachDialect,
    migrateDownThrough,
    migrateUpThrough,
    migrateUpToBefore,
} from '../helpers.ts'
import {
    insertSigningKey,
    insertSigningTransaction,
} from '../seeds/003-alter-date-fields.ts'

const TARGET = 4

// Keys of the synchronous API: raw public keys and 64-byte private keys
const LEGACY = createKeyPair()
const PUBLIC_ONLY = createKeyPair().publicKey
// Keys of the signing scheme: SPKI public keys and PKCS#8 private keys
const CURRENT = await signingScheme('ed25519').createKeyPair()
const ML_DSA = await signingScheme('ml-dsa-65').createKeyPair()
// A key the signing scheme recognises but has no private keys for
const ECDSA_PUBLIC_KEY =
    'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEJOnYLrCwiPzjnvprHp9yEszNvQlfcO+HyThdAQwNDepImVNBeWlp2d3mPVF1Z2rHVlObdmhOxku7fx0yKluXYw=='

async function seed(db: Kysely<DB>) {
    await insertSigningKey(db, {
        id: 'legacy',
        userId: 'alice',
        publicKey: LEGACY.publicKey,
        privateKey: LEGACY.privateKey,
    })
    await insertSigningKey(db, {
        id: 'public-only',
        userId: 'alice',
        publicKey: PUBLIC_ONLY,
        privateKey: null,
    })
    await insertSigningKey(db, {
        id: 'current',
        userId: 'alice',
        publicKey: CURRENT.publicKey,
        privateKey: CURRENT.privateKey,
    })
    await insertSigningTransaction(db, {
        id: 'tx',
        userId: 'alice',
        publicKey: LEGACY.publicKey,
    })
}

async function keys(db: Kysely<DB>) {
    const { rows } = await sql<{
        id: string
        publicKey: string
        privateKey: string | null
    }>`
        SELECT id, public_key, private_key FROM signing_keys ORDER BY id
    `.execute(db)
    return Object.fromEntries(
        rows.map(({ id, publicKey, privateKey }) => [
            id,
            { publicKey, privateKey },
        ])
    )
}

async function transactionKeys(db: Kysely<DB>) {
    const { rows } = await sql<{ publicKey: string }>`
        SELECT public_key FROM signing_transactions
    `.execute(db)
    return rows.map(({ publicKey }) => publicKey)
}

forEachDialect(
    'migration 004 - public keys to SPKI and private keys to PKCS#8',
    ({ getDb }) => {
        test('converts legacy keys and keeps converted ones', async () => {
            const db = getDb()
            await migrateUpToBefore(db, TARGET)
            await seed(db)

            await migrateUpThrough(db, TARGET)

            expect(await keys(db)).toEqual({
                legacy: {
                    publicKey: toSpkiPublicKey(LEGACY.publicKey),
                    privateKey: toPkcs8PrivateKey(LEGACY.privateKey, 'ed25519'),
                },
                'public-only': {
                    publicKey: toSpkiPublicKey(PUBLIC_ONLY),
                    privateKey: null,
                },
                current: CURRENT,
            })
            expect(await transactionKeys(db)).toEqual([
                toSpkiPublicKey(LEGACY.publicKey),
            ])
        })

        test('keeps SPKI Ed25519 and ML-DSA keys, also when it runs again', async () => {
            const db = getDb()
            await migrateUpToBefore(db, TARGET)
            await seed(db)
            await insertSigningKey(db, {
                id: 'ml-dsa',
                userId: 'alice',
                publicKey: ML_DSA.publicKey,
                privateKey: ML_DSA.privateKey,
            })
            await insertSigningTransaction(db, {
                id: 'ml-dsa-tx',
                userId: 'alice',
                publicKey: ML_DSA.publicKey,
            })
            await migrateUpThrough(db, TARGET)
            const afterFirstRun = await keys(db)
            const transactionsAfterFirstRun = await transactionKeys(db)
            expect(afterFirstRun).toMatchObject({
                current: CURRENT,
                'ml-dsa': ML_DSA,
            })
            expect(transactionsAfterFirstRun).toEqual(
                expect.arrayContaining([
                    toSpkiPublicKey(LEGACY.publicKey),
                    ML_DSA.publicKey,
                ])
            )

            await up(db)

            expect(await keys(db)).toEqual(afterFirstRun)
            expect((await transactionKeys(db)).sort()).toEqual(
                transactionsAfterFirstRun.sort()
            )
        })

        test('changes nothing, signing keys included, when a transaction public key does not convert', async () => {
            const db = getDb()
            await migrateUpToBefore(db, TARGET)
            await seed(db)
            await insertSigningTransaction(db, {
                id: 'unexpected-tx',
                userId: 'alice',
                publicKey: 'not-a-key',
            })
            const before = await keys(db)

            await expect(up(db)).rejects.toThrow(
                'transactions of public key not-a-key'
            )
            expect(await keys(db)).toEqual(before)
            expect((await transactionKeys(db)).sort()).toEqual(
                [LEGACY.publicKey, 'not-a-key'].sort()
            )
        })

        test.each([
            ['a public key that is not a key', 'not-a-key', LEGACY.privateKey],
            ['a private key that is not a key', LEGACY.publicKey, 'encrypted'],
            [
                'a private key of another public key',
                PUBLIC_ONLY,
                LEGACY.privateKey,
            ],
        ])(
            'changes nothing and names the row for %s',
            async (_case, publicKey, privateKey) => {
                const db = getDb()
                await migrateUpToBefore(db, TARGET)
                await seed(db)
                await insertSigningKey(db, {
                    id: 'unexpected',
                    userId: 'alice',
                    publicKey,
                    privateKey,
                })
                const before = await keys(db)

                const error = await up(db).catch((e: Error) => e)

                expect(error).toBeInstanceOf(Error)
                expect((error as Error).message).toContain(
                    'signing key unexpected'
                )
                expect((error as Error).message).not.toContain(
                    LEGACY.privateKey
                )
                expect(await keys(db)).toEqual(before)
                expect(await transactionKeys(db)).toEqual([LEGACY.publicKey])
            }
        )

        test('changes nothing and names the row for an ECDSA key', async () => {
            const db = getDb()
            await migrateUpToBefore(db, TARGET)
            await seed(db)
            await insertSigningKey(db, {
                id: 'ecdsa',
                userId: 'alice',
                publicKey: ECDSA_PUBLIC_KEY,
                privateKey: LEGACY.privateKey,
            })
            const before = await keys(db)

            await expect(up(db)).rejects.toThrow(
                'signing key ecdsa: its key is ecdsa-p256, whose private keys the signing scheme does not support'
            )
            expect(await keys(db)).toEqual(before)
        })

        test('down converts keys back to raw public keys and 64-byte private keys', async () => {
            const db = getDb()
            await migrateUpToBefore(db, TARGET)
            await seed(db)
            await migrateUpThrough(db, TARGET)

            await migrateDownThrough(db, TARGET)

            const currentRaw = Buffer.from(CURRENT.publicKey, 'base64')
                .subarray(-32)
                .toString('base64')
            const currentSeed = Buffer.from(
                CURRENT.privateKey,
                'base64'
            ).subarray(-32)
            expect(await keys(db)).toEqual({
                legacy: LEGACY,
                'public-only': { publicKey: PUBLIC_ONLY, privateKey: null },
                current: {
                    publicKey: currentRaw,
                    privateKey: Buffer.concat([
                        currentSeed,
                        Buffer.from(currentRaw, 'base64'),
                    ]).toString('base64'),
                },
            })
            expect(await transactionKeys(db)).toEqual([LEGACY.publicKey])
        })

        test('down refuses and changes nothing when there is an ML-DSA key', async () => {
            const db = getDb()
            await migrateUpToBefore(db, TARGET)
            await seed(db)
            await migrateUpThrough(db, TARGET)
            await insertSigningKey(db, {
                id: 'ml-dsa',
                userId: 'alice',
                publicKey: ML_DSA.publicKey,
                privateKey: ML_DSA.privateKey,
            })
            const before = await keys(db)

            await expect(down(db)).rejects.toThrow(
                /signing key ml-dsa: its key is ml-dsa-65/
            )
            expect(await keys(db)).toEqual(before)
        })
    }
)
