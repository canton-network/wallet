// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    signingAlgorithmOf,
    ed25519RawPublicKey,
    toSpkiPublicKey,
} from '@canton-network/core-signing-scheme'
import { type Kysely, sql } from 'kysely'

import type { DB } from '../schema.ts'

// Older signing-fireblocks versions returned raw keys as hex.
const HEX_KEY = /^[0-9a-f]{64}$/i
// Wallets of participant-hosted parties hold the party's namespace instead of a key.
const NAMESPACE = /^1220[0-9a-f]{64}$/i

const TABLES = ['wallets', 'messages_raw'] as const

/**
 * Converts every public key; namespaces stay as they are. A conversion throws
 * for a value the migration cannot handle. Nothing is written unless every
 * value converts: the error lists every value that did not.
 *
 * Failing the whole migration keeps the store to one format and stops the
 * gateway until an operator fixes or deletes the listed rows, as other
 * migrations do with data they cannot migrate.
 */
async function convertPublicKeys(
    db: Kysely<DB>,
    convert: (publicKey: string) => string
): Promise<void> {
    await db.transaction().execute(async (trx) => {
        const failures: string[] = []
        for (const table of TABLES) {
            const { rows } = await sql<{ publicKey: string }>`
                SELECT DISTINCT public_key FROM ${sql.table(table)}
            `.execute(trx)
            for (const { publicKey } of rows) {
                if (NAMESPACE.test(publicKey)) continue
                let converted: string
                try {
                    converted = convert(publicKey)
                } catch (error) {
                    failures.push(
                        `${table} public key ${publicKey}: ${(error as Error).message}`
                    )
                    continue
                }
                if (converted !== publicKey) {
                    await sql`
                        UPDATE ${sql.table(table)}
                        SET public_key = ${converted}
                        WHERE public_key = ${publicKey}
                    `.execute(trx)
                }
            }
        }
        if (failures.length > 0) {
            throw new Error(
                `Cannot convert ${failures.length} public keys, so nothing was changed. Fix or delete the rows holding them, then restart:\n${failures.join('\n')}`
            )
        }
    })
}

// Public keys become SPKI, raw and hex Ed25519 keys included. SPKI keys stay as
// they are, so running it again changes nothing.
export async function up(db: Kysely<DB>): Promise<void> {
    await convertPublicKeys(db, (publicKey) =>
        toSpkiPublicKey(
            HEX_KEY.test(publicKey)
                ? Buffer.from(publicKey, 'hex').toString('base64')
                : publicKey
        )
    )
}

// Turns Ed25519 keys back into raw keys, the form the code before this migration
// expects. Refuses if there are keys of another algorithm (ML-DSA), which that
// code cannot use in any form.
export async function down(db: Kysely<DB>): Promise<void> {
    await convertPublicKeys(db, (publicKey) => {
        const algorithm = signingAlgorithmOf(publicKey)
        if (algorithm !== 'ed25519') {
            throw new Error(
                `the key is ${algorithm}, which versions before this migration cannot use`
            )
        }
        return ed25519RawPublicKey(publicKey)
    })
}
