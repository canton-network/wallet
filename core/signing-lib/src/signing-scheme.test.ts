// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { createPublicKey } from 'node:crypto'

import { base64ToBytes, bytesToBase64 } from '@canton-network/core-types'
import { configure, reset } from '@logtape/logtape'
import { createLogRecorder } from '@logtape/testing/recorder'
import nacl from 'tweetnacl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
    createKeyPair,
    getPublicKeyFromPrivate,
    signMessage,
    signTransactionHash,
    verifySignedTxHash,
} from './index.ts'
import { signingScheme, type SigningAlgorithm } from './signing-scheme.ts'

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
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

const ALGORITHMS: {
    algorithm: SigningAlgorithm
    webCryptoName: string
    /** Length in the default format, SPKI */
    publicKeyLength: number
    rawPublicKeyLength: number
    spkiPublicKeyLength: number
    nodeKeyType: string
    privateKeyLength: number
    signatureLength: number
}[] = [
    {
        algorithm: 'ed25519',
        webCryptoName: 'Ed25519',
        publicKeyLength: 44,
        rawPublicKeyLength: 32,
        spkiPublicKeyLength: 44,
        nodeKeyType: 'ed25519',
        privateKeyLength: 32,
        signatureLength: 64,
    },
    {
        algorithm: 'ml-dsa-65',
        webCryptoName: 'ML-DSA-65',
        publicKeyLength: 1974,
        rawPublicKeyLength: 1952,
        spkiPublicKeyLength: 1974,
        nodeKeyType: 'ml-dsa-65',
        privateKeyLength: 32,
        signatureLength: 3309,
    },
]

describe.each(ALGORITHMS)(
    '$algorithm',
    ({
        algorithm,
        webCryptoName,
        publicKeyLength,
        rawPublicKeyLength,
        spkiPublicKeyLength,
        nodeKeyType,
        privateKeyLength,
        signatureLength,
    }) => {
        const scheme = signingScheme(algorithm)
        const webCryptoSupported = (
            globalThis as {
                SubtleCrypto?: { supports?: (o: string, a: string) => boolean }
            }
        ).SubtleCrypto?.supports?.('sign', webCryptoName)

        describe.each([
            ['WebCrypto', withWebCrypto, webCryptoSupported],
            ['pure-JS fallback', withoutWebCrypto, true],
        ] as const)('%s', (_name, run, available) => {
            it.runIf(available)('creates a key pair', async () => {
                const { publicKey, privateKey } = await run(() =>
                    scheme.createKeyPair()
                )

                expect(base64ToBytes(publicKey)).toHaveLength(publicKeyLength)
                expect(base64ToBytes(privateKey)).toHaveLength(privateKeyLength)
            })

            it.runIf(available)(
                'creates the public key in the requested format',
                async () => {
                    const seed = new Uint8Array(32).fill(3)
                    const raw = base64ToBytes(
                        (
                            await run(() =>
                                scheme.createKeyPair({
                                    seed,
                                    publicKeyFormat: 'raw',
                                })
                            )
                        ).publicKey
                    )
                    const spki = base64ToBytes(
                        (
                            await run(() =>
                                scheme.createKeyPair({
                                    seed,
                                    publicKeyFormat: 'spki',
                                })
                            )
                        ).publicKey
                    )

                    expect(raw).toHaveLength(rawPublicKeyLength)
                    expect(spki).toHaveLength(spkiPublicKeyLength)
                    expect(spki.subarray(-rawPublicKeyLength)).toEqual(raw)
                    expect(
                        createPublicKey({
                            key: Buffer.from(spki),
                            format: 'der',
                            type: 'spki',
                        }).asymmetricKeyType
                    ).toBe(nodeKeyType)
                }
            )

            it.runIf(available)(
                'verifies with a public key in either format',
                async () => {
                    const { privateKey } = await run(() =>
                        scheme.createKeyPair()
                    )
                    const signature = await run(() =>
                        scheme.signTransactionHash(TX_HASH, privateKey)
                    )

                    for (const publicKeyFormat of ['raw', 'spki'] as const) {
                        const publicKey = await run(() =>
                            scheme.getPublicKeyFromPrivate(privateKey, {
                                publicKeyFormat,
                            })
                        )
                        expect(
                            await run(() =>
                                scheme.verifySignedTxHash(
                                    TX_HASH,
                                    publicKey,
                                    signature
                                )
                            )
                        ).toBe(true)
                    }
                }
            )

            it.runIf(available)(
                'derives the public key from the private key',
                async () => {
                    const { publicKey, privateKey } = await run(() =>
                        scheme.createKeyPair()
                    )

                    expect(
                        await run(() =>
                            scheme.getPublicKeyFromPrivate(privateKey)
                        )
                    ).toBe(publicKey)
                }
            )

            it.runIf(available)(
                'signs the UTF-8 encoding of a message',
                async () => {
                    const message = 'Grüezi 👋'
                    const { publicKey, privateKey } = await run(() =>
                        scheme.createKeyPair()
                    )
                    const signature = await run(() =>
                        scheme.signMessage(message, privateKey)
                    )

                    expect(
                        await run(() =>
                            scheme.verifySignedTxHash(
                                bytesToBase64(
                                    new TextEncoder().encode(message)
                                ),
                                publicKey,
                                signature
                            )
                        )
                    ).toBe(true)
                }
            )

            it.runIf(available)(
                'is deterministic for a given seed',
                async () => {
                    const seed = new Uint8Array(32).fill(7)

                    expect(
                        await run(() => scheme.createKeyPair({ seed }))
                    ).toEqual(await run(() => scheme.createKeyPair({ seed })))
                }
            )

            it.runIf(available)(
                'produces a signature that verifies',
                async () => {
                    const { publicKey, privateKey } = await run(() =>
                        scheme.createKeyPair()
                    )
                    const signature = await run(() =>
                        scheme.signTransactionHash(TX_HASH, privateKey)
                    )

                    expect(base64ToBytes(signature)).toHaveLength(
                        signatureLength
                    )
                    expect(
                        await run(() =>
                            scheme.verifySignedTxHash(
                                TX_HASH,
                                publicKey,
                                signature
                            )
                        )
                    ).toBe(true)
                }
            )

            it.runIf(available)(
                'is rejected with a different public key',
                async () => {
                    const { privateKey } = await run(() =>
                        scheme.createKeyPair()
                    )
                    const { publicKey: otherPublicKey } = await run(() =>
                        scheme.createKeyPair()
                    )
                    const signature = await run(() =>
                        scheme.signTransactionHash(TX_HASH, privateKey)
                    )

                    expect(
                        await run(() =>
                            scheme.verifySignedTxHash(
                                TX_HASH,
                                otherPublicKey,
                                signature
                            )
                        )
                    ).toBe(false)
                }
            )

            it.runIf(available)(
                'rejects a signature of the wrong length',
                async () => {
                    const { publicKey } = await run(() =>
                        scheme.createKeyPair()
                    )

                    expect(
                        await run(() =>
                            scheme.verifySignedTxHash(
                                TX_HASH,
                                publicKey,
                                bytesToBase64(new Uint8Array(10))
                            )
                        )
                    ).toBe(false)
                }
            )

            it.runIf(available)('rejects a malformed public key', async () => {
                await expect(
                    run(() =>
                        scheme.verifySignedTxHash(
                            TX_HASH,
                            bytesToBase64(new Uint8Array(publicKeyLength - 1)),
                            bytesToBase64(new Uint8Array(signatureLength))
                        )
                    )
                ).rejects.toThrow(webCryptoName)
            })

            it.runIf(available)(
                'rejects a private key of the wrong length',
                async () => {
                    await expect(
                        run(() =>
                            scheme.signTransactionHash(
                                TX_HASH,
                                bytesToBase64(
                                    new Uint8Array(privateKeyLength + 1)
                                )
                            )
                        )
                    ).rejects.toThrow(webCryptoName)
                }
            )

            it.runIf(available)(
                'rejects a seed of the wrong length',
                async () => {
                    await expect(
                        run(() =>
                            scheme.createKeyPair({ seed: new Uint8Array(31) })
                        )
                    ).rejects.toThrow('Seed must be 32 bytes, got 31')
                }
            )
        })

        describe.runIf(webCryptoSupported)('implementation selection', () => {
            it('uses WebCrypto when it is supported', async () => {
                const sign = vi.spyOn(globalThis.crypto.subtle, 'sign')
                const { privateKey } = await scheme.createKeyPair()
                await scheme.signTransactionHash(TX_HASH, privateKey)

                expect(sign).toHaveBeenCalledOnce()
            })

            it.each([
                ['SubtleCrypto.supports is missing', withSupports()],
                ['the algorithm is not supported', withoutWebCrypto],
            ])('falls back when %s', async (_name, run) => {
                const sign = vi.spyOn(globalThis.crypto.subtle, 'sign')
                const { privateKey } = await run(() => scheme.createKeyPair())
                await run(() => scheme.signTransactionHash(TX_HASH, privateKey))

                expect(sign).not.toHaveBeenCalled()
            })

            it('uses WebCrypto for the operations it supports', async () => {
                const subtle = globalThis.crypto.subtle as unknown as {
                    getPublicKey: (...args: unknown[]) => unknown
                    sign: (...args: unknown[]) => unknown
                }
                const getPublicKey = vi.spyOn(subtle, 'getPublicKey')
                const sign = vi.spyOn(subtle, 'sign')
                const run = withSupports((method) => method !== 'getPublicKey')

                const { privateKey } = await run(() => scheme.createKeyPair())
                await run(() => scheme.signTransactionHash(TX_HASH, privateKey))

                expect(getPublicKey).not.toHaveBeenCalled()
                expect(sign).toHaveBeenCalledOnce()
            })

            describe('logging', () => {
                const recorder = createLogRecorder()

                beforeEach(async () => {
                    await configure({
                        sinks: { recorder: recorder.sink },
                        loggers: [
                            {
                                category: ['core', 'signing-lib'],
                                sinks: ['recorder'],
                                lowestLevel: 'debug',
                            },
                        ],
                    })
                })

                afterEach(async () => {
                    recorder.clear()
                    await reset()
                })

                it('logs the fallback at debug level', async () => {
                    await withoutWebCrypto(() => scheme.createKeyPair())

                    recorder.assertLogged({
                        category: ['core', 'signing-lib', 'signing-scheme'],
                        level: 'debug',
                        properties: {
                            operation: 'publicKeyFromSeed',
                            algorithm: webCryptoName,
                        },
                    })
                })

                it('does not log when WebCrypto is used', async () => {
                    await scheme.createKeyPair()

                    expect(recorder.records).toHaveLength(0)
                })
            })
        })

        describe.runIf(webCryptoSupported)(
            'WebCrypto and pure-JS interoperability',
            () => {
                it('derive the same key pair from a seed', async () => {
                    const seed = new Uint8Array(32).fill(42)

                    expect(
                        await withoutWebCrypto(() =>
                            scheme.createKeyPair({ seed })
                        )
                    ).toEqual(await scheme.createKeyPair({ seed }))
                })

                it('verify each others signatures', async () => {
                    const { publicKey, privateKey } =
                        await scheme.createKeyPair()

                    const jsSignature = await withoutWebCrypto(() =>
                        scheme.signTransactionHash(TX_HASH, privateKey)
                    )
                    const webSignature = await scheme.signTransactionHash(
                        TX_HASH,
                        privateKey
                    )

                    expect(
                        await scheme.verifySignedTxHash(
                            TX_HASH,
                            publicKey,
                            jsSignature
                        )
                    ).toBe(true)
                    expect(
                        await withoutWebCrypto(() =>
                            scheme.verifySignedTxHash(
                                TX_HASH,
                                publicKey,
                                webSignature
                            )
                        )
                    ).toBe(true)
                })
            }
        )
    }
)

describe.each([
    ['WebCrypto', withWebCrypto],
    ['pure-JS fallback', withoutWebCrypto],
] as const)('ed25519 with the synchronous API (%s)', (_name, run) => {
    const scheme = signingScheme('ed25519')
    const seedOf = (legacyPrivateKey: string) =>
        bytesToBase64(base64ToBytes(legacyPrivateKey).subarray(0, 32))
    const legacyOf = (seed: string) =>
        bytesToBase64(nacl.sign.keyPair.fromSeed(base64ToBytes(seed)).secretKey)

    it('accepts keys from the synchronous API', async () => {
        const legacy = createKeyPair()

        expect(
            await run(() =>
                scheme.getPublicKeyFromPrivate(legacy.privateKey, {
                    publicKeyFormat: 'raw',
                })
            )
        ).toBe(legacy.publicKey)
        expect(
            await run(() =>
                scheme.signTransactionHash(TX_HASH, legacy.privateKey)
            )
        ).toBe(signTransactionHash(TX_HASH, legacy.privateKey))
        expect(
            await run(() => scheme.signMessage('hello', legacy.privateKey))
        ).toBe(signMessage('hello', legacy.privateKey))
        expect(
            await run(() =>
                scheme.verifySignedTxHash(
                    TX_HASH,
                    legacy.publicKey,
                    signTransactionHash(TX_HASH, legacy.privateKey)
                )
            )
        ).toBe(true)
    })

    it('signs the same with a synchronous-API key and its seed', async () => {
        const legacy = createKeyPair()

        expect(
            await run(() =>
                scheme.signTransactionHash(TX_HASH, seedOf(legacy.privateKey))
            )
        ).toBe(
            await run(() =>
                scheme.signTransactionHash(TX_HASH, legacy.privateKey)
            )
        )
    })

    it('creates keys the synchronous API accepts after conversion', async () => {
        const { publicKey, privateKey } = await run(() =>
            scheme.createKeyPair({ publicKeyFormat: 'raw' })
        )
        const legacyPrivateKey = legacyOf(privateKey)
        const signature = await run(() =>
            scheme.signTransactionHash(TX_HASH, privateKey)
        )

        expect(getPublicKeyFromPrivate(legacyPrivateKey)).toBe(publicKey)
        expect(signTransactionHash(TX_HASH, legacyPrivateKey)).toBe(signature)
        expect(verifySignedTxHash(TX_HASH, publicKey, signature)).toBe(true)
    })

    it('rejects a 64-byte private key with a mismatched public key', async () => {
        const mismatched = base64ToBytes(createKeyPair().privateKey)
        mismatched.set(base64ToBytes(createKeyPair().publicKey), 32)

        await expect(
            run(() =>
                scheme.signTransactionHash(TX_HASH, bytesToBase64(mismatched))
            )
        ).rejects.toThrow('does not end with the public key of its seed')
    })
})
