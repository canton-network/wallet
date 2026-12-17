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

const toSpki = (publicKey: string): string =>
    toSpkiPublicKey(
        HEX_KEY.test(publicKey)
            ? Buffer.from(publicKey, 'hex').toString('base64')
            : publicKey
    )

const toRawEd25519 = (publicKey: string): string =>
    signingAlgorithmOf(publicKey) === 'ed25519'
        ? ed25519RawPublicKey(publicKey)
        : publicKey

/** Converts every public key. A conversion that throws leaves the value unchanged. */
async function convertPublicKeys(
    db: Kysely<DB>,
    convert: (publicKey: string) => string,
    onUnconverted: (table: string, publicKey: string) => void = () => {}
): Promise<void> {
    await db.transaction().execute(async (trx) => {
        for (const table of TABLES) {
            const { rows } = await sql<{ publicKey: string }>`
                SELECT DISTINCT public_key FROM ${sql.table(table)}
            `.execute(trx)
            for (const { publicKey } of rows) {
                let converted: string
                try {
                    converted = convert(publicKey)
                } catch {
                    onUnconverted(table, publicKey)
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
    })
}

export async function up(db: Kysely<DB>): Promise<void> {
    await convertPublicKeys(db, toSpki, (table, publicKey) => {
        if (!NAMESPACE.test(publicKey)) {
            console.warn(
                `Leaving public key ${publicKey} in ${table} unchanged: it is not a raw or SPKI public key`
            )
        }
    })
}

// Turns Ed25519 keys back into raw keys, the form the code before this migration expects.
// Keys of other algorithms (ML-DSA) can only have been created after this migration and the
// earlier code can't use them in any form, so they stay SPKI.
export async function down(db: Kysely<DB>): Promise<void> {
    await convertPublicKeys(db, toRawEd25519)
}
