// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    fingerprint,
    signingScheme,
    type LocalSigningAlgorithm,
} from '@canton-network/core-signing-scheme'
import { describe, expect, it } from 'vitest'

import { excerpt, filterKeys, fingerprintKeys } from './keys.ts'

const createKey = async (name: string, algorithm: LocalSigningAlgorithm) => {
    const { publicKey } = await signingScheme(algorithm).createKeyPair()
    return { id: name, name, publicKey }
}

describe('fingerprintKeys', () => {
    it("maps each public key to Canton's fingerprint", async () => {
        const key = await createKey('Treasury', 'ed25519')

        const fingerprints = await fingerprintKeys([key.publicKey])

        expect(fingerprints.get(key.publicKey)).toBe(
            await fingerprint(key.publicKey)
        )
    })

    it('leaves out keys that are not base64', async () => {
        const key = await createKey('Treasury', 'ed25519')

        const fingerprints = await fingerprintKeys([
            key.publicKey,
            'not a key!',
        ])

        expect([...fingerprints.keys()]).toEqual([key.publicKey])
    })
})

describe('excerpt', () => {
    it('keeps both ends of a value too long to show whole', async () => {
        const { publicKey } = await createKey('Vault', 'ml-dsa-65')

        const short = excerpt(publicKey)

        expect(short.length).toBeLessThan(publicKey.length)
        expect(publicKey.startsWith(short.slice(0, 8))).toBe(true)
        expect(publicKey.endsWith(short.slice(-8))).toBe(true)
    })

    it('keeps a value short enough to show whole', () => {
        expect(excerpt('abc')).toBe('abc')
    })
})

describe('filterKeys', () => {
    const setup = async () => {
        const keys = [
            await createKey('Treasury', 'ed25519'),
            await createKey('Operations', 'ed25519'),
        ]
        return {
            keys,
            fingerprints: await fingerprintKeys(
                keys.map((key) => key.publicKey)
            ),
        }
    }

    it('matches the name, ignoring case', async () => {
        const { keys, fingerprints } = await setup()

        expect(filterKeys(keys, 'TREAS', fingerprints)).toEqual([keys[0]])
    })

    it('matches the whole fingerprint, ignoring case', async () => {
        const { keys, fingerprints } = await setup()
        const query = fingerprints.get(keys[1]!.publicKey)!.toUpperCase()

        expect(filterKeys(keys, query, fingerprints)).toEqual([keys[1]])
    })

    it('matches the whole public key, ignoring the blanks around it', async () => {
        const { keys, fingerprints } = await setup()
        const query = ` ${keys[0]!.publicKey}\n`

        expect(filterKeys(keys, query, fingerprints)).toEqual([keys[0]])
    })

    it('does not match a part of a public key or fingerprint', async () => {
        const { keys, fingerprints } = await setup()
        const publicKey = keys[0]!.publicKey
        const keyFingerprint = fingerprints.get(publicKey)!

        expect(filterKeys(keys, publicKey.slice(1), fingerprints)).toEqual([])
        expect(filterKeys(keys, keyFingerprint.slice(1), fingerprints)).toEqual(
            []
        )
    })

    it('keeps every key for a blank query', async () => {
        const { keys, fingerprints } = await setup()

        expect(filterKeys(keys, '  ', fingerprints)).toEqual(keys)
    })

    it('keeps no key when nothing matches', async () => {
        const { keys, fingerprints } = await setup()

        expect(filterKeys(keys, 'no such key', fingerprints)).toEqual([])
    })
})
