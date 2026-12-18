// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { Kysely } from 'kysely'

import type { DB } from '../schema.ts'
import { isPostgres } from '../utils.ts'

// Postgres B-tree index entries hold at most about 2.7 kB. This is forward-looking: an
// ML-DSA-65 SPKI key (2632 base64 characters) still fits, but an ML-DSA-87 one (3488), which
// is not supported yet, would not. A hash index stores a hash of the key instead and serves
// the exact-match lookups by public key. SQLite indexes have no such limit, so its index
// stays as it is.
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

// Fails if a public key too long for a B-tree index was stored after `up` ran.
export async function down(db: Kysely<DB>): Promise<void> {
    if (!(await isPostgres(db))) return
    await db.schema.dropIndex(INDEX).ifExists().execute()
    await db.schema
        .createIndex(INDEX)
        .on('signing_keys')
        .column('public_key')
        .execute()
}
