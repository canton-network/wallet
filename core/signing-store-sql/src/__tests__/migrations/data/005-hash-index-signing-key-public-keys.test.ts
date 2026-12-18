// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { randomBytes } from 'node:crypto'

import { type Kysely, sql } from 'kysely'
import { expect, test } from 'vitest'

import type { DB } from '../../../schema.ts'
import {
    forEachDialect,
    indexExists,
    migrateDownThrough,
    migrateUpThrough,
    migrateUpToBefore,
} from '../helpers.ts'
import { insertSigningKey } from '../seeds/003-alter-date-fields.ts'

const TARGET = 5
const INDEX = 'idx_signing_keys_public_key'
// Random, so Postgres can't compress it, and as long as an ML-DSA-87 SPKI key (2614 bytes)
const LONG_PUBLIC_KEY = randomBytes(2614).toString('base64')

async function indexMethod(db: Kysely<DB>): Promise<string | undefined> {
    const { rows } = await sql<{ indexdef: string }>`
        SELECT indexdef FROM pg_indexes
        WHERE schemaname = 'public' AND indexname = ${INDEX}
    `.execute(db)
    return rows[0]?.indexdef.match(/USING (\w+)/)?.[1]
}

async function keyIdsByPublicKey(db: Kysely<DB>, publicKey: string) {
    const { rows } = await sql<{ id: string }>`
        SELECT id FROM signing_keys WHERE public_key = ${publicKey}
    `.execute(db)
    return rows.map(({ id }) => id)
}

forEachDialect(
    'migration 005 - hash index on signing key public keys',
    ({ dialect, getDb }) => {
        test('stores and finds a public key too long for a B-tree index', async () => {
            const db = getDb()
            await migrateUpToBefore(db, TARGET)
            if (dialect === 'postgres') {
                await expect(
                    insertSigningKey(db, {
                        id: 'before',
                        userId: 'alice',
                        publicKey: LONG_PUBLIC_KEY,
                    })
                ).rejects.toThrow(/index row size/)
            }

            await migrateUpThrough(db, TARGET)
            await insertSigningKey(db, {
                id: 'long',
                userId: 'alice',
                publicKey: LONG_PUBLIC_KEY,
            })

            expect(await indexExists(db, 'signing_keys', INDEX)).toBe(true)
            if (dialect === 'postgres') {
                expect(await indexMethod(db)).toBe('hash')
            }
            expect(await keyIdsByPublicKey(db, LONG_PUBLIC_KEY)).toEqual([
                'long',
            ])
        })

        test('down restores the B-tree index', async () => {
            const db = getDb()
            await migrateUpThrough(db, TARGET)

            await migrateDownThrough(db, TARGET)

            expect(await indexExists(db, 'signing_keys', INDEX)).toBe(true)
            if (dialect === 'postgres') {
                expect(await indexMethod(db)).toBe('btree')
            }
        })
    }
)
