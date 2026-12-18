// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { Kysely } from 'kysely'

import type { DB } from '../schema.ts'
import { isPostgres } from '../utils.ts'

// Postgres B-tree index entries hold at most about 2.7 kB, less than the public keys of some
// algorithms (an ML-DSA-87 SPKI key is 3488 base64 characters). A hash index stores a hash of
// the key instead and serves the exact-match lookups by public key. SQLite indexes have no such
// limit, so its index stays as it is.
const INDEX = 'idx_signing_keys_public_key'

export async function up(db: Kysely<DB>): Promise<void> {
    if (!(await isPostgres(db))) return
    await db.schema.dropIndex(INDEX).ifExists().execute()
    await db.schema
        .createIndex(INDEX)
        .on('signing_keys')
        .using('hash')
        .column('public_key')
        .execute()
}

// Fails if a public key is too long for a B-tree index has been stored since.
export async function down(db: Kysely<DB>): Promise<void> {
    if (!(await isPostgres(db))) return
    await db.schema.dropIndex(INDEX).ifExists().execute()
    await db.schema
        .createIndex(INDEX)
        .on('signing_keys')
        .column('public_key')
        .execute()
}
