// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    ed25519RawPublicKey,
    isLocalSigningAlgorithm,
    signingAlgorithmOf,
    signingScheme,
    toPkcs8PrivateKey,
    toSpkiPublicKey,
} from '@canton-network/core-signing-scheme'
import { type Kysely, sql } from 'kysely'

import type { DB } from '../schema.ts'

interface Keys {
    publicKey: string
    privateKey: string | null
}

/**
 * Converts the keys of every signing key and transaction. Converting a row
 * throws for a value the migration cannot handle. Nothing is written unless
 * every row converts: the error lists every row that did not, by ID for signing
 * keys and by public key for transactions, never with a private key.
 *
 * Failing the whole migration keeps the store to one format, which key lookups
 * rely on, and stops the gateway until an operator fixes or deletes the listed
 * rows, as other migrations do with data they cannot migrate.
 */
async function convertKeys(
    db: Kysely<DB>,
    convertKey: (keys: Keys) => Promise<Keys>,
    convertPublicKey: (publicKey: string) => string
): Promise<void> {
    await db.transaction().execute(async (trx) => {
        const failures: string[] = []
        const fail = (row: string, error: unknown) =>
            failures.push(`${row}: ${(error as Error).message}`)

        const keys = await sql<Keys & { id: string }>`
            SELECT id, public_key, private_key FROM signing_keys
        `.execute(trx)
        for (const { id, ...row } of keys.rows) {
            let converted: Keys
            try {
                converted = await convertKey(row)
            } catch (error) {
                fail(`signing key ${id}`, error)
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
                    WHERE id = ${id}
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
            } catch (error) {
                fail(`transactions of public key ${publicKey}`, error)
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

        if (failures.length > 0) {
            throw new Error(
                `Cannot convert the keys of ${failures.length} rows, so nothing was changed. Fix or delete these rows, then restart:\n${failures.join('\n')}`
            )
        }
    })
}

// Public keys become SPKI and private keys PKCS#8, the formats the signing scheme
// creates. Values already in those formats stay as they are, so running it again
// changes nothing.
export async function up(db: Kysely<DB>): Promise<void> {
    await convertKeys(
        db,
        async ({ publicKey, privateKey }) => {
            const spkiPublicKey = toSpkiPublicKey(publicKey)
            if (privateKey === null) {
                return { publicKey: spkiPublicKey, privateKey }
            }
            const algorithm = signingAlgorithmOf(spkiPublicKey)
            if (!isLocalSigningAlgorithm(algorithm)) {
                throw new Error(
                    `its key is ${algorithm}, whose private keys the signing scheme does not support`
                )
            }
            const pkcs8PrivateKey = toPkcs8PrivateKey(privateKey, algorithm)
            const derivedPublicKey =
                await signingScheme(algorithm).getPublicKeyFromPrivate(
                    pkcs8PrivateKey
                )
            if (derivedPublicKey !== spkiPublicKey) {
                throw new Error(
                    'its private key does not belong to its public key'
                )
            }
            return { publicKey: spkiPublicKey, privateKey: pkcs8PrivateKey }
        },
        toSpkiPublicKey
    )
}

/**
 * Returns an Ed25519 public key raw. Refuses a key of another algorithm, which
 * versions before this migration cannot use in any form.
 */
function ed25519OnlyRawPublicKey(publicKey: string): string {
    if (signingAlgorithmOf(publicKey) !== 'ed25519') {
        throw new Error(
            `its key is ${signingAlgorithmOf(publicKey)}, which versions before this migration cannot use`
        )
    }
    return ed25519RawPublicKey(publicKey)
}

// Turns keys back into raw Ed25519 public keys and tweetnacl's 64-byte private
// keys (the seed followed by the public key), the formats the code before this
// migration expects. Refuses if there are keys of another algorithm (ML-DSA),
// which that code cannot use in any form.
export async function down(db: Kysely<DB>): Promise<void> {
    await convertKeys(
        db,
        async ({ publicKey, privateKey }) => {
            const rawPublicKey = ed25519OnlyRawPublicKey(publicKey)
            if (privateKey === null) {
                return { publicKey: rawPublicKey, privateKey }
            }
            // An Ed25519 PKCS#8 private key ends with its 32-byte seed
            const seed = Buffer.from(
                toPkcs8PrivateKey(privateKey, 'ed25519'),
                'base64'
            ).subarray(-32)
            return {
                publicKey: rawPublicKey,
                privateKey: Buffer.concat([
                    seed,
                    Buffer.from(rawPublicKey, 'base64'),
                ]).toString('base64'),
            }
        },
        ed25519OnlyRawPublicKey
    )
}
