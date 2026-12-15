// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { type Kysely, sql } from 'kysely'

import type { DB } from '../schema.ts'

// Existing sessions get the migration time as created_at, so a tokenless
// self-issued login session left over from before is cleaned up after the
// usual delay. Their expiry stays unknown: only the token hash is stored, so
// the exp claim can't be read back.
export async function up(db: Kysely<DB>): Promise<void> {
    await db.schema
        .alterTable('sessions')
        .addColumn('created_at', 'text')
        .execute()
    await db.schema
        .alterTable('sessions')
        .addColumn('expires_at', 'text')
        .execute()
    await sql`
        UPDATE sessions SET created_at = ${new Date().toISOString()}
    `.execute(db)
}

export async function down(db: Kysely<DB>): Promise<void> {
    await db.schema.alterTable('sessions').dropColumn('expires_at').execute()
    await db.schema.alterTable('sessions').dropColumn('created_at').execute()
}
