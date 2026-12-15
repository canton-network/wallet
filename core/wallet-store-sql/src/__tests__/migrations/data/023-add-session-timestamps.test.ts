// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { sql } from 'kysely'
import { expect, test } from 'vitest'

import {
    forEachDialect,
    hasColumn,
    listColumns,
    migrateDownThrough,
    migrateUpThrough,
    migrateUpToBefore,
} from '../helpers.ts'
import { insertSession as insertSession022 } from '../seeds/022-hash-session-access-token.ts'
import { insertSession as insertSession023 } from '../seeds/023-add-session-timestamps.ts'

const TARGET = 23
const TABLE = 'sessions'

forEachDialect('migration 023 - session timestamps', ({ getDb }) => {
    test('adds nullable created_at and expires_at and dates existing sessions to the migration', async () => {
        const db = getDb()
        await migrateUpToBefore(db, TARGET)
        await insertSession022(db, {
            id: 'logged-in',
            network: 'network-1',
            accessTokenHash: 'token-hash',
            userId: 'alice',
            origin: 'https://dapp.example',
        })
        await insertSession022(db, {
            id: 'onboarding',
            network: 'network-1',
            userId: 'bob',
            origin: 'https://dapp.example',
        })

        const before = new Date().toISOString()
        await migrateUpThrough(db, TARGET)
        const after = new Date().toISOString()

        const byName = new Map(
            (await listColumns(db, TABLE)).map((c) => [c.name, c])
        )
        expect(byName.get('created_at')?.nullable).toBe(true)
        expect(byName.get('expires_at')?.nullable).toBe(true)

        const rows = await sql<{
            id: string
            accessTokenHash: string | null
            createdAt: string
            expiresAt: string | null
        }>`
            SELECT id, access_token_hash, created_at, expires_at
            FROM sessions ORDER BY id
        `.execute(db)
        expect(rows.rows).toEqual([
            {
                id: 'logged-in',
                accessTokenHash: 'token-hash',
                createdAt: expect.any(String),
                expiresAt: null,
            },
            {
                id: 'onboarding',
                accessTokenHash: null,
                createdAt: expect.any(String),
                expiresAt: null,
            },
        ])
        for (const { createdAt } of rows.rows) {
            expect(createdAt >= before && createdAt <= after).toBe(true)
        }
    })

    test('runs on an empty sessions table', async () => {
        const db = getDb()
        await migrateUpThrough(db, TARGET)

        expect(await hasColumn(db, TABLE, 'created_at')).toBe(true)
        const rows = await sql`SELECT id FROM sessions`.execute(db)
        expect(rows.rows).toEqual([])
    })

    test('down removes both columns and keeps sessions', async () => {
        const db = getDb()
        await migrateUpThrough(db, TARGET)
        await insertSession023(db, {
            id: 'session-1',
            network: 'network-1',
            accessTokenHash: 'token-hash',
            userId: 'alice',
            origin: 'https://dapp.example',
            createdAt: '2026-12-07T10:00:00.000Z',
            expiresAt: '2026-12-07T11:00:00.000Z',
        })

        await migrateDownThrough(db, TARGET)

        expect(await hasColumn(db, TABLE, 'created_at')).toBe(false)
        expect(await hasColumn(db, TABLE, 'expires_at')).toBe(false)
        const rows = await sql`
            SELECT id, access_token_hash FROM sessions
        `.execute(db)
        expect(rows.rows).toEqual([
            { id: 'session-1', accessTokenHash: 'token-hash' },
        ])
    })
})
