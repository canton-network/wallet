// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    createKeyPair,
    toSpkiPublicKey,
} from '@canton-network/core-signing-scheme'
import { type Kysely, sql } from 'kysely'
import { expect, test, vi } from 'vitest'

import { up } from '../../../migrations/004-public-keys-to-spki-and-seeds.ts'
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

const KEY = createKeyPair()
const SEED = Buffer.from(KEY.privateKey, 'base64')
    .subarray(0, 32)
    .toString('base64')
const PUBLIC_ONLY = createKeyPair().publicKey

async function seed(db: Kysely<DB>) {
    await insertSigningKey(db, {
        id: 'key',
        userId: 'alice',
        publicKey: KEY.publicKey,
        privateKey: KEY.privateKey,
    })
    await insertSigningKey(db, {
        id: 'public-only',
        userId: 'alice',
        publicKey: PUBLIC_ONLY,
        privateKey: null,
    })
    await insertSigningKey(db, {
        id: 'encrypted',
        userId: 'alice',
        publicKey: PUBLIC_ONLY,
        privateKey: 'encrypted',
    })
    await insertSigningKey(db, {
        id: 'other',
        userId: 'alice',
        publicKey: 'not-a-key',
        privateKey: KEY.privateKey,
    })
    await insertSigningTransaction(db, {
        id: 'tx',
        userId: 'alice',
        publicKey: KEY.publicKey,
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
    'migration 004 - public keys to SPKI and private keys to seeds',
    ({ getDb }) => {
        test('converts Ed25519 keys and leaves values it does not recognise', async () => {
            const db = getDb()
            await migrateUpToBefore(db, TARGET)
            await seed(db)
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

            await migrateUpThrough(db, TARGET)

            expect(await keys(db)).toEqual({
                key: {
                    publicKey: toSpkiPublicKey(KEY.publicKey),
                    privateKey: SEED,
                },
                'public-only': {
                    publicKey: toSpkiPublicKey(PUBLIC_ONLY),
                    privateKey: null,
                },
                encrypted: {
                    publicKey: toSpkiPublicKey(PUBLIC_ONLY),
                    privateKey: 'encrypted',
                },
                other: { publicKey: 'not-a-key', privateKey: KEY.privateKey },
            })
            expect(await transactionKeys(db)).toEqual([
                toSpkiPublicKey(KEY.publicKey),
            ])
            expect(warn).toHaveBeenCalledTimes(2)
            warn.mockRestore()
        })

        test('changes nothing when it runs again', async () => {
            const db = getDb()
            await migrateUpToBefore(db, TARGET)
            await seed(db)
            await migrateUpThrough(db, TARGET)
            const afterFirstRun = await keys(db)

            await up(db)

            expect(await keys(db)).toEqual(afterFirstRun)
        })

        test('down converts SPKI keys to raw and seeds to 64-byte private keys', async () => {
            const db = getDb()
            await migrateUpToBefore(db, TARGET)
            await seed(db)
            await migrateUpThrough(db, TARGET)

            await migrateDownThrough(db, TARGET)

            expect(await keys(db)).toEqual({
                key: { publicKey: KEY.publicKey, privateKey: KEY.privateKey },
                'public-only': { publicKey: PUBLIC_ONLY, privateKey: null },
                encrypted: { publicKey: PUBLIC_ONLY, privateKey: 'encrypted' },
                other: { publicKey: 'not-a-key', privateKey: KEY.privateKey },
            })
            expect(await transactionKeys(db)).toEqual([KEY.publicKey])
        })
    }
)
