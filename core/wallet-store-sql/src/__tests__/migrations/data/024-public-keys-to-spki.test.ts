// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { signingScheme } from '@canton-network/core-signing-scheme'
import { type Kysely, sql } from 'kysely'
import { expect, test } from 'vitest'

import { down, up } from '../../../migrations/024-public-keys-to-spki.ts'
import type { DB } from '../../../schema.ts'
import {
    forEachDialect,
    migrateDownThrough,
    migrateUpThrough,
    migrateUpToBefore,
} from '../helpers.ts'
import { insertIdp, insertNetwork } from '../seeds/001-init.ts'
import { insertWallet } from '../seeds/005-add-wallet-disabled-reason.ts'
import { insertMessageRaw } from '../seeds/021-add-message-kind.ts'

const TARGET = 24

const RAW_KEY = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8='
const SPKI_KEY = 'MCowBQYDK2VwAyEAAAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8='
const HEX_KEY =
    '1f1e1d1c1b1a191817161514131211100f0e0d0c0b0a09080706050403020100'
const HEX_KEY_RAW = 'Hx4dHBsaGRgXFhUUExIREA8ODQwLCgkIBwYFBAMCAQA='
const HEX_KEY_SPKI =
    'MCowBQYDK2VwAyEAHx4dHBsaGRgXFhUUExIREA8ODQwLCgkIBwYFBAMCAQA='
const NAMESPACE =
    '1220aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const NOT_A_KEY = 'not-a-key'
const ML_DSA_KEY = (await signingScheme('ml-dsa-65').createKeyPair()).publicKey
const ECDSA_KEY =
    'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEJOnYLrCwiPzjnvprHp9yEszNvQlfcO+HyThdAQwNDepImVNBeWlp2d3mPVF1Z2rHVlObdmhOxku7fx0yKluXYw=='

const WALLET_KEYS = {
    raw: RAW_KEY,
    spki: SPKI_KEY,
    hex: HEX_KEY,
    namespace: NAMESPACE,
}

/** Inserts a wallet of alice on network-1 for each party ID and public key. */
async function insertWallets(
    db: Kysely<DB>,
    publicKeys: Record<string, string>
) {
    for (const [partyId, publicKey] of Object.entries(publicKeys)) {
        await insertWallet(db, {
            partyId,
            publicKey,
            userId: 'alice',
            networkId: 'network-1',
        })
    }
}

async function seed(db: Kysely<DB>) {
    await insertIdp(db, { id: 'idp-1' })
    await insertNetwork(db, { id: 'network-1', idpId: 'idp-1' })
    await insertWallets(db, WALLET_KEYS)
    await insertMessageRaw(db, {
        id: 'message-1',
        kind: 'regular',
        status: 'pending',
        partyId: 'raw',
        publicKey: RAW_KEY,
        message: 'hello',
        userId: 'alice',
        networkId: 'network-1',
        createdAt: '2026-12-11T10:00:00.000Z',
    })
}

async function walletKeys(db: Kysely<DB>) {
    const { rows } = await sql<{ partyId: string; publicKey: string }>`
        SELECT party_id, public_key FROM wallets ORDER BY party_id
    `.execute(db)
    return Object.fromEntries(
        rows.map(({ partyId, publicKey }) => [partyId, publicKey])
    )
}

async function messageKeys(db: Kysely<DB>) {
    const { rows } = await sql<{ publicKey: string }>`
        SELECT public_key FROM messages_raw
    `.execute(db)
    return rows.map(({ publicKey }) => publicKey)
}

forEachDialect('migration 024 - public keys to SPKI', ({ getDb }) => {
    test('converts raw and hex Ed25519 keys to SPKI and leaves namespaces', async () => {
        const db = getDb()
        await migrateUpToBefore(db, TARGET)
        await seed(db)

        await migrateUpThrough(db, TARGET)

        expect(await walletKeys(db)).toEqual({
            raw: SPKI_KEY,
            spki: SPKI_KEY,
            hex: HEX_KEY_SPKI,
            namespace: NAMESPACE,
        })
        expect(await messageKeys(db)).toEqual([SPKI_KEY])
    })

    test('keeps SPKI Ed25519, ML-DSA and ECDSA keys', async () => {
        const db = getDb()
        await migrateUpToBefore(db, TARGET)
        await seed(db)
        await insertWallets(db, {
            'spki-ed25519': SPKI_KEY,
            'ml-dsa': ML_DSA_KEY,
            ecdsa: ECDSA_KEY,
        })

        await migrateUpThrough(db, TARGET)

        expect(await walletKeys(db)).toMatchObject({
            'spki-ed25519': SPKI_KEY,
            'ml-dsa': ML_DSA_KEY,
            ecdsa: ECDSA_KEY,
        })
    })

    test('converts hex keys left by older signing-fireblocks versions, lowercase and uppercase', async () => {
        const db = getDb()
        await migrateUpToBefore(db, TARGET)
        await seed(db)
        await insertWallets(db, {
            'hex-lower': HEX_KEY,
            'hex-upper': HEX_KEY.toUpperCase(),
        })

        await migrateUpThrough(db, TARGET)

        expect(await walletKeys(db)).toMatchObject({
            'hex-lower': HEX_KEY_SPKI,
            'hex-upper': HEX_KEY_SPKI,
        })
    })

    test('changes nothing when it runs again', async () => {
        const db = getDb()
        await migrateUpToBefore(db, TARGET)
        await seed(db)
        await migrateUpThrough(db, TARGET)
        const afterFirstRun = await walletKeys(db)

        await up(db)

        expect(await walletKeys(db)).toEqual(afterFirstRun)
    })

    test('changes nothing and names the value when a public key is not a key', async () => {
        const db = getDb()
        await migrateUpToBefore(db, TARGET)
        await seed(db)
        await insertWallet(db, {
            partyId: 'other',
            publicKey: NOT_A_KEY,
            userId: 'alice',
            networkId: 'network-1',
        })
        const before = await walletKeys(db)

        await expect(up(db)).rejects.toThrow(`wallets public key ${NOT_A_KEY}`)
        expect(await walletKeys(db)).toEqual(before)
        expect(await messageKeys(db)).toEqual([RAW_KEY])
    })

    test('down converts SPKI keys to raw and leaves namespaces', async () => {
        const db = getDb()
        await migrateUpToBefore(db, TARGET)
        await seed(db)
        await migrateUpThrough(db, TARGET)

        await migrateDownThrough(db, TARGET)

        expect(await walletKeys(db)).toEqual({
            raw: RAW_KEY,
            spki: RAW_KEY,
            hex: HEX_KEY_RAW,
            namespace: NAMESPACE,
        })
        expect(await messageKeys(db)).toEqual([RAW_KEY])
    })

    test('down refuses and changes nothing when there is an ML-DSA key', async () => {
        const db = getDb()
        await migrateUpToBefore(db, TARGET)
        await seed(db)
        await migrateUpThrough(db, TARGET)
        await insertWallet(db, {
            partyId: 'ml-dsa',
            publicKey: ML_DSA_KEY,
            userId: 'alice',
            networkId: 'network-1',
        })
        const before = await walletKeys(db)

        await expect(down(db)).rejects.toThrow('the key is ml-dsa-65')
        expect(await walletKeys(db)).toEqual(before)
    })
})
