// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { generateKeyPairSync } from 'crypto'

import { base64ToBytes, bytesToBase64 } from '@canton-network/core-types'
import { afterEach, describe, expect, it, vi } from 'vitest'

import * as mlDsa from './ml-dsa.ts'

const TX_HASH = 'iL6weD45T2EoaZutQpBjdKtkGX0mDbBbsM/utRi6OsI='

const loadWithoutWebCrypto = async (): Promise<typeof mlDsa> => {
    const { getRandomValues } = globalThis.crypto
    vi.resetModules()
    vi.stubGlobal('crypto', {
        getRandomValues: getRandomValues.bind(globalThis.crypto),
        subtle: undefined,
    })
    const module = await import('./ml-dsa.ts')
    await module.isWebCryptoMlDsa65Supported()
    vi.unstubAllGlobals()
    return module
}

afterEach(() => {
    vi.unstubAllGlobals()
})

const webCryptoSupported = await mlDsa.isWebCryptoMlDsa65Supported()

describe('ML-DSA-65 DER encoding', () => {
    it('matches the SubjectPublicKeyInfo encoding of Node crypto', () => {
        const nodeDer = new Uint8Array(
            generateKeyPairSync('ml-dsa-65').publicKey.export({
                type: 'spki',
                format: 'der',
            })
        )
        const raw = mlDsa.mlDsa65PublicKeyFromDer(nodeDer)

        expect(mlDsa.mlDsa65PublicKeyToDer(raw)).toEqual(nodeDer)
    })

    it('rejects keys of the wrong length or algorithm', () => {
        expect(() => mlDsa.mlDsa65PublicKeyToDer(new Uint8Array(32))).toThrow()
        expect(() =>
            mlDsa.mlDsa65PublicKeyFromDer(new Uint8Array(1974))
        ).toThrow()
    })
})

const implementations: [string, () => Promise<typeof mlDsa>, boolean][] = [
    ['WebCrypto', async () => mlDsa, webCryptoSupported],
    ['pure-JS fallback', loadWithoutWebCrypto, true],
]

describe.each(implementations)('%s', (_name, load, available) => {
    const options = { fallback: true }

    it.runIf(available)(
        'creates a DER SPKI public key and a 32-byte seed',
        async () => {
            const lib = await load()
            const { publicKey, privateKey } =
                await lib.createMlDsa65KeyPair(options)

            expect(base64ToBytes(publicKey)).toHaveLength(1974)
            expect(base64ToBytes(privateKey)).toHaveLength(32)
        }
    )

    it.runIf(available)('is deterministic for a given seed', async () => {
        const lib = await load()
        const seed = new Uint8Array(32).fill(7)

        expect(await lib.createMlDsa65KeyPair({ ...options, seed })).toEqual(
            await lib.createMlDsa65KeyPair({ ...options, seed })
        )
    })

    it.runIf(available)(
        'produces a 3309-byte signature that verifies',
        async () => {
            const lib = await load()
            const { publicKey, privateKey } =
                await lib.createMlDsa65KeyPair(options)
            const signature = await lib.signTransactionHashMlDsa65(
                TX_HASH,
                privateKey,
                options
            )

            expect(base64ToBytes(signature)).toHaveLength(3309)
            expect(
                await lib.verifySignedTxHashMlDsa65(
                    TX_HASH,
                    publicKey,
                    signature,
                    options
                )
            ).toBe(true)
        }
    )

    it.runIf(available)('is rejected with a different public key', async () => {
        const lib = await load()
        const { privateKey } = await lib.createMlDsa65KeyPair(options)
        const { publicKey: otherPublicKey } =
            await lib.createMlDsa65KeyPair(options)
        const signature = await lib.signTransactionHashMlDsa65(
            TX_HASH,
            privateKey,
            options
        )

        expect(
            await lib.verifySignedTxHashMlDsa65(
                TX_HASH,
                otherPublicKey,
                signature,
                options
            )
        ).toBe(false)
    })
})

describe.runIf(webCryptoSupported)(
    'WebCrypto and pure-JS interoperability',
    () => {
        it('derive the same key pair from a seed', async () => {
            const js = await loadWithoutWebCrypto()
            const seed = new Uint8Array(32).fill(42)

            expect(
                await js.createMlDsa65KeyPair({ seed, fallback: true })
            ).toEqual(await mlDsa.createMlDsa65KeyPair({ seed }))
        })

        it('verify each other’s signatures', async () => {
            const js = await loadWithoutWebCrypto()
            const options = { fallback: true }
            const { publicKey, privateKey } = await mlDsa.createMlDsa65KeyPair()

            const jsSignature = await js.signTransactionHashMlDsa65(
                TX_HASH,
                privateKey,
                options
            )
            const webSignature = await mlDsa.signTransactionHashMlDsa65(
                TX_HASH,
                privateKey
            )

            expect(
                await mlDsa.verifySignedTxHashMlDsa65(
                    TX_HASH,
                    publicKey,
                    jsSignature
                )
            ).toBe(true)
            expect(
                await js.verifySignedTxHashMlDsa65(
                    TX_HASH,
                    publicKey,
                    webSignature,
                    options
                )
            ).toBe(true)
        })
    }
)

describe('without WebCrypto support', () => {
    it('falls back to the pure-JS implementation by default', async () => {
        const lib = await loadWithoutWebCrypto()
        const { publicKey, privateKey } = await lib.createMlDsa65KeyPair()
        const signature = await lib.signTransactionHashMlDsa65(
            TX_HASH,
            privateKey
        )

        expect(
            await lib.verifySignedTxHashMlDsa65(TX_HASH, publicKey, signature)
        ).toBe(true)
    })

    it('throws when the pure-JS fallback is disabled', async () => {
        const lib = await loadWithoutWebCrypto()

        await expect(
            lib.createMlDsa65KeyPair({ fallback: false })
        ).rejects.toThrow(
            `ML-DSA-65 is not supported by the WebCrypto API in this environment. The fallback was disabled with { fallback: false }.`
        )
    })

    it('rejects a private key that is not a 32-byte seed', async () => {
        const lib = await loadWithoutWebCrypto()

        await expect(
            lib.signTransactionHashMlDsa65(
                TX_HASH,
                bytesToBase64(new Uint8Array(4032))
            )
        ).rejects.toThrow(/32-byte seed/)
    })
})
