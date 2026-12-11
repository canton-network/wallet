// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { expect, test } from 'vitest'

import {
    columnNames,
    forEachDialect,
    listColumns,
    migrateDownThrough,
    migrateUpThrough,
    migrateUpToBefore,
    primaryKeyColumns,
    tableExists,
} from '../helpers.ts'

const TARGET = 23
const TABLE = 'clear_signing_descriptors'

forEachDialect('migration 023 - clear-signing descriptors', ({ getDb }) => {
    test('creates clear_signing_descriptors with a composite primary key', async () => {
        const db = getDb()
        await migrateUpToBefore(db, TARGET)
        expect(await tableExists(db, TABLE)).toBe(false)

        await migrateUpThrough(db, TARGET)

        expect(await tableExists(db, TABLE)).toBe(true)
        expect(await primaryKeyColumns(db, TABLE)).toEqual([
            'user_id',
            'kind',
            'binding_key',
        ])
        expect(await columnNames(db, TABLE)).toEqual(
            [
                'user_id',
                'kind',
                'binding_key',
                'descriptor',
                'created_at',
            ].sort()
        )

        const cols = await listColumns(db, TABLE)
        for (const column of cols) {
            expect(column.nullable).toBe(false)
        }
    })

    test('down drops clear_signing_descriptors', async () => {
        const db = getDb()
        await migrateUpThrough(db, TARGET)
        await db
            .insertInto('clearSigningDescriptors')
            .values({
                userId: 'user-1',
                kind: 'canton-prepared-transaction',
                bindingKey: 'pkg:Mod:Ent',
                descriptor: '{}',
                createdAt: '2026-05-08T13:00:00.000Z',
            })
            .execute()

        await migrateDownThrough(db, TARGET)

        expect(await tableExists(db, TABLE)).toBe(false)
    })
})
