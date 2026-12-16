// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { sql } from 'kysely'
import { expect, test } from 'vitest'

import {
    forEachDialect,
    migrateDownThrough,
    migrateUpThrough,
    migrateUpToBefore,
    hasColumn,
    listColumns,
} from '../helpers.ts'
import { insertIdp as insertIdp017 } from '../seeds/017-make-idp-issuer-nullable.ts'
import { insertIdp as insertIdp023 } from '../seeds/023-add-idp-prompt.ts'

const TARGET = 23
const TABLE = 'idps'

forEachDialect('migration 023 - idp prompt', ({ getDb }) => {
    test('adds nullable prompt and preserves existing rows', async () => {
        const db = getDb()
        await migrateUpToBefore(db, TARGET)

        await insertIdp017(db, {
            id: 'idp-1',
            type: 'oauth',
            issuer: 'https://issuer.example',
            configUrl:
                'https://issuer.example/.well-known/openid-configuration',
        })

        await migrateUpThrough(db, TARGET)

        const cols = await listColumns(db, TABLE)
        const byName = new Map(cols.map((c) => [c.name, c]))
        expect(byName.get('prompt')?.nullable).toBe(true)

        const rows = await sql`SELECT id, prompt FROM idps`.execute(db)
        expect(rows.rows).toEqual([{ id: 'idp-1', prompt: null }])
    })

    test('down removes prompt and preserves existing rows', async () => {
        const db = getDb()
        await migrateUpThrough(db, TARGET)

        await insertIdp023(db, {
            id: 'idp-2',
            type: 'oauth',
            issuer: 'https://issuer.example',
            configUrl:
                'https://issuer.example/.well-known/openid-configuration',
            prompt: 'login',
        })

        await migrateDownThrough(db, TARGET)

        expect(await hasColumn(db, TABLE, 'prompt')).toBe(false)

        const rows = await sql`SELECT * FROM idps`.execute(db)
        expect(rows.rows).toHaveLength(1)
        expect(rows.rows[0]).toMatchObject({ id: 'idp-2', type: 'oauth' })
        expect(rows.rows[0]).not.toHaveProperty('prompt')
    })
})
