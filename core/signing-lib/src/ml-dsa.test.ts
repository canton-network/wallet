// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { generateKeyPairSync } from 'crypto'

import { base64ToBytes, bytesToBase64 } from '@canton-network/core-types'
import { afterEach, describe, expect, it, vi } from 'vitest'

import * as mlDsa from './ml-dsa.ts'

const TX_HASH = 'iL6weD45T2EoaZutQpBjdKtkGX0mDbBbsM/utRi6OsI='

type Run = <T>(fn: () => Promise<T>) => Promise<T>

const withSupports =
    (supports?: (operation: string, algorithm: string) => boolean): Run =>
    async (fn) => {
        vi.stubGlobal('SubtleCrypto', supports ? { supports } : {})
        try {
            return await fn()
        } finally {
            vi.unstubAllGlobals()
        }
    }

const withoutWebCrypto = withSupports(() => false)
const withWebCrypto: Run = (fn) => fn()

afterEach(() => {
    vi.unstubAllGlobals()
})

const webCryptoSupported = mlDsa.isWebCryptoMlDsa65Supported()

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

describe('WebCrypto support detection', () => {
    it('is not supported without SubtleCrypto.supports', async () => {
        await withSupports()(async () => {
            expect(mlDsa.isWebCryptoMlDsa65Supported()).toBe(false)
        })
    })

    it('is not supported when any operation used is unsupported', async () => {
        await withSupports((operation) => operation !== 'getPublicKey')(
            async () => {
                expect(mlDsa.isWebCryptoMlDsa65Supported()).toBe(false)
            }
        )
    })

    it('asks SubtleCrypto.supports about ML-DSA-65', async () => {
        const supports = vi.fn(() => true)
        await withSupports(supports)(async () => {
            expect(mlDsa.isWebCryptoMlDsa65Supported()).toBe(true)
        })
        expect(supports).toHaveBeenCalledWith('sign', 'ML-DSA-65')
        expect(supports).toHaveBeenCalledWith('verify', 'ML-DSA-65')
    })
})

const implementations: [string, Run, boolean][] = [
    ['WebCrypto', withWebCrypto, webCryptoSupported],
    ['pure-JS fallback', withoutWebCrypto, true],
]

describe.each(implementations)('%s', (_name, run, available) => {
    it.runIf(available)(
        'creates a DER SPKI public key and a 32-byte seed',
        async () => {
            const { publicKey, privateKey } = await run(() =>
                mlDsa.createMlDsa65KeyPair()
            )

            expect(base64ToBytes(publicKey)).toHaveLength(1974)
            expect(base64ToBytes(privateKey)).toHaveLength(32)
        }
    )

    it.runIf(available)('is deterministic for a given seed', async () => {
        const seed = new Uint8Array(32).fill(7)

        expect(await run(() => mlDsa.createMlDsa65KeyPair({ seed }))).toEqual(
            await run(() => mlDsa.createMlDsa65KeyPair({ seed }))
        )
    })

    it.runIf(available)(
        'produces a 3309-byte signature that verifies',
        async () => {
            const { publicKey, privateKey } = await run(() =>
                mlDsa.createMlDsa65KeyPair()
            )
            const signature = await run(() =>
                mlDsa.signTransactionHashMlDsa65(TX_HASH, privateKey)
            )

            expect(base64ToBytes(signature)).toHaveLength(3309)
            expect(
                await run(() =>
                    mlDsa.verifySignedTxHashMlDsa65(
                        TX_HASH,
                        publicKey,
                        signature
                    )
                )
            ).toBe(true)
        }
    )

    it.runIf(available)('is rejected with a different public key', async () => {
        const { privateKey } = await run(() => mlDsa.createMlDsa65KeyPair())
        const { publicKey: otherPublicKey } = await run(() =>
            mlDsa.createMlDsa65KeyPair()
        )
        const signature = await run(() =>
            mlDsa.signTransactionHashMlDsa65(TX_HASH, privateKey)
        )

        expect(
            await run(() =>
                mlDsa.verifySignedTxHashMlDsa65(
                    TX_HASH,
                    otherPublicKey,
                    signature
                )
            )
        ).toBe(false)
    })

    it.runIf(available)('rejects a malformed public key', async () => {
        await expect(
            run(() =>
                mlDsa.verifySignedTxHashMlDsa65(
                    TX_HASH,
                    bytesToBase64(new Uint8Array(1974)),
                    bytesToBase64(new Uint8Array(3309))
                )
            )
        ).rejects.toThrow('Not a DER X.509 SubjectPublicKeyInfo ML-DSA-65 key')
    })
})

describe.runIf(webCryptoSupported)('scheme selection', () => {
    it('uses WebCrypto when it is supported', async () => {
        const sign = vi.spyOn(globalThis.crypto.subtle, 'sign')
        const { privateKey } = await mlDsa.createMlDsa65KeyPair()
        await mlDsa.signTransactionHashMlDsa65(TX_HASH, privateKey)

        expect(sign).toHaveBeenCalledOnce()
        sign.mockRestore()
    })

    it('does not use WebCrypto when it lacks ML-DSA-65', async () => {
        const sign = vi.spyOn(globalThis.crypto.subtle, 'sign')
        await withoutWebCrypto(async () => {
            const { privateKey } = await mlDsa.createMlDsa65KeyPair()
            await mlDsa.signTransactionHashMlDsa65(TX_HASH, privateKey)
        })

        expect(sign).not.toHaveBeenCalled()
        sign.mockRestore()
    })
})

describe.runIf(webCryptoSupported)(
    'WebCrypto and pure-JS interoperability',
    () => {
        it('derive the same key pair from a seed', async () => {
            const seed = new Uint8Array(32).fill(42)

            expect(
                await withoutWebCrypto(() =>
                    mlDsa.createMlDsa65KeyPair({ seed })
                )
            ).toEqual(await mlDsa.createMlDsa65KeyPair({ seed }))
        })

        it('verify each others signatures', async () => {
            const { publicKey, privateKey } = await mlDsa.createMlDsa65KeyPair()

            const jsSignature = await withoutWebCrypto(() =>
                mlDsa.signTransactionHashMlDsa65(TX_HASH, privateKey)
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
                await withoutWebCrypto(() =>
                    mlDsa.verifySignedTxHashMlDsa65(
                        TX_HASH,
                        publicKey,
                        webSignature
                    )
                )
            ).toBe(true)
        })
    }
)

describe('without WebCrypto support', () => {
    it('falls back to the pure-JS implementation by default', async () => {
        await withoutWebCrypto(async () => {
            const { publicKey, privateKey } = await mlDsa.createMlDsa65KeyPair()
            const signature = await mlDsa.signTransactionHashMlDsa65(
                TX_HASH,
                privateKey
            )

            expect(
                await mlDsa.verifySignedTxHashMlDsa65(
                    TX_HASH,
                    publicKey,
                    signature
                )
            ).toBe(true)
        })
    })

    it('throws when the pure-JS fallback is disabled', async () => {
        await expect(
            withoutWebCrypto(() =>
                mlDsa.createMlDsa65KeyPair({ fallback: false })
            )
        ).rejects.toThrow(
            'ML-DSA-65 is not supported by the WebCrypto API in this environment. The fallback was disabled with { fallback: false }.'
        )
    })

    it('rejects a private key that is not a 32-byte seed', async () => {
        await expect(
            withoutWebCrypto(() =>
                mlDsa.signTransactionHashMlDsa65(
                    TX_HASH,
                    bytesToBase64(new Uint8Array(4032))
                )
            )
        ).rejects.toThrow(/32-byte seed/)
    })
})
