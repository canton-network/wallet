// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    signingAlgorithmOf,
    signingScheme,
    ed25519RawPublicKey,
    toSpkiPublicKey,
} from '@canton-network/core-signing-scheme'
import { type Kysely, sql } from 'kysely'

import type { DB } from '../schema.ts'

/** Returns an Ed25519 SPKI public key as the raw key, and other keys as given. */
const toRawEd25519 = (publicKey: string): string =>
    signingAlgorithmOf(publicKey) === 'ed25519'
        ? ed25519RawPublicKey(publicKey)
        : publicKey

/** Returns the seed of the private key of an SPKI public key, if it is that private key. */
async function seedOf(
    privateKey: string,
    spkiPublicKey: string
): Promise<string | undefined> {
    const scheme = signingScheme(signingAlgorithmOf(spkiPublicKey))
    try {
        return (await scheme.getPublicKeyFromPrivate(privateKey)) ===
            spkiPublicKey
            ? scheme.getSeedFromPrivate(privateKey)
            : undefined
    } catch {
        return undefined
    }
}

/** Returns an Ed25519 seed as the 64-byte private key of tweetnacl. */
function naclPrivateKeyOf(privateKey: string, rawPublicKey: string): string {
    const seed = Buffer.from(privateKey, 'base64')
    return seed.length === 32
        ? Buffer.concat([seed, Buffer.from(rawPublicKey, 'base64')]).toString(
              'base64'
          )
        : privateKey
}

interface KeyRow {
    id: string
    publicKey: string
    privateKey: string | null
}

/**
 * Converts the keys of every signing key and transaction. A conversion that throws
 * leaves the value unchanged.
 */
async function convertKeys(
    db: Kysely<DB>,
    convertKey: (row: KeyRow) => Promise<Omit<KeyRow, 'id'>>,
    convertPublicKey: (publicKey: string) => string,
    onUnconvertedKey: (row: KeyRow) => void = () => {}
): Promise<void> {
    await db.transaction().execute(async (trx) => {
        const keys = await sql<KeyRow>`
            SELECT id, public_key, private_key FROM signing_keys
        `.execute(trx)
        for (const row of keys.rows) {
            let converted: Omit<KeyRow, 'id'>
            try {
                converted = await convertKey(row)
            } catch {
                onUnconvertedKey(row)
                continue
            }
            if (
                converted.publicKey !== row.publicKey ||
                converted.privateKey !== row.privateKey
            ) {
                await sql`
                    UPDATE signing_keys
                    SET public_key = ${converted.publicKey},
                        private_key = ${converted.privateKey}
                    WHERE id = ${row.id}
                `.execute(trx)
            }
        }

        const transactions = await sql<{ publicKey: string }>`
            SELECT DISTINCT public_key FROM signing_transactions
        `.execute(trx)
        for (const { publicKey } of transactions.rows) {
            let converted: string
            try {
                converted = convertPublicKey(publicKey)
            } catch {
                continue
            }
            if (converted !== publicKey) {
                await sql`
                    UPDATE signing_transactions
                    SET public_key = ${converted}
                    WHERE public_key = ${publicKey}
                `.execute(trx)
            }
        }
    })
}

export async function up(db: Kysely<DB>): Promise<void> {
    await convertKeys(
        db,
        async ({ id, publicKey, privateKey }) => {
            const spkiPublicKey = toSpkiPublicKey(publicKey)
            if (!privateKey) return { publicKey: spkiPublicKey, privateKey }
            const seed = await seedOf(privateKey, spkiPublicKey)
            if (!seed) {
                console.warn(
                    `Leaving the private key of signing key ${id} unchanged: it is not the private key of its public key`
                )
            }
            return { publicKey: spkiPublicKey, privateKey: seed ?? privateKey }
        },
        toSpkiPublicKey,
        ({ id }) =>
            console.warn(
                `Leaving signing key ${id} unchanged: its public key is not a raw or SPKI public key`
            )
    )
}

// Turns Ed25519 keys back into raw public keys and 64-byte private keys, the form the code
// before this migration expects. Keys of other algorithms (ML-DSA) can only have been created
// after this migration and the earlier code can't use them in any form, so they stay as they are.
export async function down(db: Kysely<DB>): Promise<void> {
    await convertKeys(
        db,
        async ({ publicKey, privateKey }) => {
            const rawPublicKey = toRawEd25519(publicKey)
            return rawPublicKey === publicKey
                ? { publicKey, privateKey }
                : {
                      publicKey: rawPublicKey,
                      privateKey:
                          privateKey &&
                          naclPrivateKeyOf(privateKey, rawPublicKey),
                  }
        },
        toRawEd25519
    )
}
