// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { createPublicKey } from 'node:crypto'

import {
    base64ToBytes,
    bytesToBase64,
    fingerprintPublicKey,
} from '@canton-network/core-types'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
    createKeyPair,
    getPublicKeyFromPrivate,
    signMessage,
    signTransactionHash,
    verifySignedTxHash,
} from './index.ts'
import {
    fingerprint,
    publicKeysEqual,
    signingAlgorithmOf,
    signingScheme,
    toRawPublicKey,
    toSpkiPublicKey,
    type SigningAlgorithm,
} from './signing-scheme.ts'

const TX_HASH = 'iL6weD45T2EoaZutQpBjdKtkGX0mDbBbsM/utRi6OsI='

/** The raw key at the end of an SPKI public key. */
const rawOf = (spkiPublicKey: string, rawLength: number) =>
    bytesToBase64(base64ToBytes(spkiPublicKey).subarray(-rawLength))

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
// Not async, so a method that throws instead of rejecting fails the test
const withWebCrypto: Run = (fn) => fn()

afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

const ALGORITHMS: {
    algorithm: SigningAlgorithm
    webCryptoName: string
    rawPublicKeyLength: number
    spkiPublicKeyLength: number
    nodeKeyType: string
    signatureLength: number
}[] = [
    {
        algorithm: 'ed25519',
        webCryptoName: 'Ed25519',
        rawPublicKeyLength: 32,
        spkiPublicKeyLength: 44,
        nodeKeyType: 'ed25519',
        signatureLength: 64,
    },
    {
        algorithm: 'ml-dsa-65',
        webCryptoName: 'ML-DSA-65',
        rawPublicKeyLength: 1952,
        spkiPublicKeyLength: 1974,
        nodeKeyType: 'ml-dsa-65',
        signatureLength: 3309,
    },
]

describe.each(ALGORITHMS)(
    '$algorithm',
    ({
        algorithm,
        webCryptoName,
        rawPublicKeyLength,
        spkiPublicKeyLength,
        nodeKeyType,
        signatureLength,
    }) => {
        const scheme = signingScheme(algorithm)

        describe.each([
            ['WebCrypto', withWebCrypto],
            ['pure-JS fallback', withoutWebCrypto],
        ] as const)('%s', (_name, run) => {
            it('derives an SPKI public key', async () => {
                const seed = bytesToBase64(new Uint8Array(32).fill(3))
                const spkiPublicKey = base64ToBytes(
                    await run(() => scheme.getPublicKeyFromPrivate(seed))
                )

                expect(spkiPublicKey).toHaveLength(spkiPublicKeyLength)
                expect(
                    createPublicKey({
                        key: Buffer.from(spkiPublicKey),
                        format: 'der',
                        type: 'spki',
                    }).asymmetricKeyType
                ).toBe(nodeKeyType)
            })

            it('signs and verifies with a public key in either format', async () => {
                const { publicKey, privateKey } = await run(() =>
                    scheme.createKeyPair()
                )
                const signature = await run(() =>
                    scheme.signTransactionHash(TX_HASH, privateKey)
                )

                expect(base64ToBytes(privateKey)).toHaveLength(32)
                expect(base64ToBytes(signature)).toHaveLength(signatureLength)
                expect(
                    await run(() => scheme.getPublicKeyFromPrivate(privateKey))
                ).toBe(publicKey)
                for (const key of [
                    publicKey,
                    rawOf(publicKey, rawPublicKeyLength),
                ]) {
                    expect(
                        await run(() =>
                            scheme.verifySignedTxHash(TX_HASH, key, signature)
                        )
                    ).toBe(true)
                }
            })

            it('signs the UTF-8 encoding of a message', async () => {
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
                            bytesToBase64(new TextEncoder().encode(message)),
                            publicKey,
                            signature
                        )
                    )
                ).toBe(true)
            })

            it('is rejected with a different public key', async () => {
                const { privateKey } = await run(() => scheme.createKeyPair())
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
            })

            it('rejects a signature of the wrong length', async () => {
                const { publicKey } = await run(() => scheme.createKeyPair())

                expect(
                    await run(() =>
                        scheme.verifySignedTxHash(
                            TX_HASH,
                            publicKey,
                            bytesToBase64(new Uint8Array(10))
                        )
                    )
                ).toBe(false)
            })

            const privateKey = bytesToBase64(new Uint8Array(32).fill(1))
            const tooLongPrivateKey = bytesToBase64(new Uint8Array(33))

            it.each<[string, () => Promise<unknown>, string]>([
                [
                    'a malformed public key',
                    () =>
                        scheme.verifySignedTxHash(
                            TX_HASH,
                            bytesToBase64(
                                new Uint8Array(spkiPublicKeyLength - 1)
                            ),
                            bytesToBase64(new Uint8Array(signatureLength))
                        ),
                    `${webCryptoName} public key must be`,
                ],
                [
                    'a private key of the wrong length when signing',
                    () =>
                        scheme.signTransactionHash(TX_HASH, tooLongPrivateKey),
                    `${webCryptoName} seed must be 32 bytes, got 33`,
                ],
                [
                    'a private key of the wrong length when deriving the public key',
                    () => scheme.getPublicKeyFromPrivate(tooLongPrivateKey),
                    `${webCryptoName} seed must be 32 bytes, got 33`,
                ],
                [
                    'a transaction hash that is not base64',
                    () => scheme.signTransactionHash('not base64!', privateKey),
                    'Invalid Base64 value',
                ],
            ])('rejects %s', async (_case, call, message) => {
                await expect(run(call)).rejects.toThrow(message)
            })
        })

        describe('implementation selection', () => {
            it.each([
                [
                    'uses WebCrypto when it supports the algorithm',
                    withWebCrypto,
                    true,
                ],
                [
                    'falls back when SubtleCrypto.supports is missing',
                    withSupports(),
                    false,
                ],
                [
                    'falls back when the algorithm is not supported',
                    withoutWebCrypto,
                    false,
                ],
                [
                    'falls back for every operation when WebCrypto lacks one method',
                    withSupports((method) => method !== 'getPublicKey'),
                    false,
                ],
            ] as const)('%s', async (_case, run, usesWebCrypto) => {
                const sign = vi.spyOn(globalThis.crypto.subtle, 'sign')
                const { privateKey } = await run(() => scheme.createKeyPair())
                await run(() => scheme.signTransactionHash(TX_HASH, privateKey))

                expect(sign).toHaveBeenCalledTimes(usesWebCrypto ? 1 : 0)
            })
        })

        describe('WebCrypto and pure-JS interoperability', () => {
            it('derive the same public key from a seed', async () => {
                const seed = bytesToBase64(new Uint8Array(32).fill(42))

                expect(
                    await withoutWebCrypto(() =>
                        scheme.getPublicKeyFromPrivate(seed)
                    )
                ).toBe(await scheme.getPublicKeyFromPrivate(seed))
            })

            it("verify each other's signatures", async () => {
                const { publicKey, privateKey } = await scheme.createKeyPair()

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
        })
    }
)

describe.each([
    ['WebCrypto', withWebCrypto],
    ['pure-JS fallback', withoutWebCrypto],
] as const)('ed25519 with the synchronous API (%s)', (_name, run) => {
    const scheme = signingScheme('ed25519')

    it('accepts keys from the synchronous API and their seeds', async () => {
        const legacy = createKeyPair()
        const seed = bytesToBase64(
            base64ToBytes(legacy.privateKey).subarray(0, 32)
        )
        const signature = signTransactionHash(TX_HASH, legacy.privateKey)

        expect(
            rawOf(
                await run(() =>
                    scheme.getPublicKeyFromPrivate(legacy.privateKey)
                ),
                32
            )
        ).toBe(legacy.publicKey)
        for (const privateKey of [legacy.privateKey, seed]) {
            expect(
                await run(() => scheme.signTransactionHash(TX_HASH, privateKey))
            ).toBe(signature)
        }
        expect(
            await run(() => scheme.signMessage('hello', legacy.privateKey))
        ).toBe(signMessage('hello', legacy.privateKey))
        expect(
            await run(() =>
                scheme.verifySignedTxHash(TX_HASH, legacy.publicKey, signature)
            )
        ).toBe(true)
    })

    it('creates keys the synchronous API accepts', async () => {
        const { publicKey, privateKey } = await run(() =>
            scheme.createKeyPair()
        )
        const signature = await run(() =>
            scheme.signTransactionHash(TX_HASH, privateKey)
        )

        expect(getPublicKeyFromPrivate(privateKey)).toBe(rawOf(publicKey, 32))
        expect(signTransactionHash(TX_HASH, privateKey)).toBe(signature)
        expect(signMessage('hello', privateKey)).toBe(
            await run(() => scheme.signMessage('hello', privateKey))
        )
        expect(verifySignedTxHash(TX_HASH, publicKey, signature)).toBe(true)
    })

    describe('handles invalid input like the synchronous API', () => {
        const { publicKey, privateKey } = createKeyPair()
        const signature = signTransactionHash(TX_HASH, privateKey)
        const badPrivateKeys = {
            'a 33-byte private key': bytesToBase64(new Uint8Array(33)),
            'an invalid base64 private key': 'not base64!',
        }

        const outcome = async (fn: () => unknown) => {
            try {
                return { value: await fn() }
            } catch (error) {
                return { error: (error as Error).message }
            }
        }

        it.each([
            ...Object.entries(badPrivateKeys).flatMap(([name, key]) => [
                [
                    `getPublicKeyFromPrivate with ${name}`,
                    () => getPublicKeyFromPrivate(key),
                    () => scheme.getPublicKeyFromPrivate(key),
                ] as const,
                [
                    `signTransactionHash with ${name}`,
                    () => signTransactionHash(TX_HASH, key),
                    () => scheme.signTransactionHash(TX_HASH, key),
                ] as const,
                [
                    `signMessage with ${name}`,
                    () => signMessage('hello', key),
                    () => scheme.signMessage('hello', key),
                ] as const,
            ]),
            [
                'signTransactionHash with an invalid base64 hash',
                () => signTransactionHash('not base64!', privateKey),
                () => scheme.signTransactionHash('not base64!', privateKey),
            ] as const,
            [
                'verifySignedTxHash with a signature of the wrong length',
                () =>
                    verifySignedTxHash(
                        TX_HASH,
                        publicKey,
                        bytesToBase64(new Uint8Array(10))
                    ),
                () =>
                    scheme.verifySignedTxHash(
                        TX_HASH,
                        publicKey,
                        bytesToBase64(new Uint8Array(10))
                    ),
            ] as const,
            [
                'verifySignedTxHash with a public key of the wrong length',
                () =>
                    verifySignedTxHash(
                        TX_HASH,
                        bytesToBase64(new Uint8Array(33)),
                        signature
                    ),
                () =>
                    scheme.verifySignedTxHash(
                        TX_HASH,
                        bytesToBase64(new Uint8Array(33)),
                        signature
                    ),
            ] as const,
        ])('%s', async (_name, synchronous, asynchronous) => {
            expect(await outcome(() => run<unknown>(asynchronous))).toEqual(
                await outcome(synchronous)
            )
        })
    })
})

describe('fingerprint', () => {
    it('hashes the raw Ed25519 key, as Canton does, in either format', async () => {
        // From https://docs.canton.network/appdev/deep-dives/external-signing-topology#3-fingerprint
        const rawPublicKey = '2RwUiIHVUVdulxzD8NKtPmIaaBqMer1A90rDjoklJPY='
        const spkiPublicKey = createPublicKey({
            key: {
                kty: 'OKP',
                crv: 'Ed25519',
                x: Buffer.from(rawPublicKey, 'base64').toString('base64url'),
            },
            format: 'jwk',
        })
            .export({ type: 'spki', format: 'der' })
            .toString('base64')

        for (const publicKey of [rawPublicKey, spkiPublicKey]) {
            expect(await fingerprint(publicKey)).toBe(
                '1220205057e331cc8929dd217e2f8e63f503b7081773de60d01fb46839700bc5caaa'
            )
        }
    })

    it('hashes an ML-DSA-65 key as given', async () => {
        const { publicKey } = await signingScheme('ml-dsa-65').createKeyPair()

        expect(await fingerprint(publicKey)).toBe(
            await fingerprintPublicKey(publicKey)
        )
    })
})

describe('signingAlgorithmOf', () => {
    it.each(ALGORITHMS)(
        'detects $algorithm from an SPKI or raw public key',
        async ({ algorithm, rawPublicKeyLength }) => {
            const { publicKey } = await signingScheme(algorithm).createKeyPair()

            expect(signingAlgorithmOf(publicKey)).toBe(algorithm)
            expect(
                signingAlgorithmOf(rawOf(publicKey, rawPublicKeyLength))
            ).toBe(algorithm)
        }
    )

    it('detects ed25519 from a key of the synchronous API', () => {
        expect(signingAlgorithmOf(createKeyPair().publicKey)).toBe('ed25519')
    })

    it('rejects a key of no supported algorithm', () => {
        expect(() =>
            signingAlgorithmOf(bytesToBase64(new Uint8Array(33)))
        ).toThrow('A public key of 33 bytes is not')
    })
})

describe('toSpkiPublicKey and toRawPublicKey', () => {
    it.each(ALGORITHMS)(
        'convert an $algorithm key from either format',
        async ({ algorithm, rawPublicKeyLength }) => {
            const { publicKey } = await signingScheme(algorithm).createKeyPair()
            const rawPublicKey = rawOf(publicKey, rawPublicKeyLength)

            for (const key of [publicKey, rawPublicKey]) {
                expect(toSpkiPublicKey(key)).toBe(publicKey)
                expect(toRawPublicKey(key)).toBe(rawPublicKey)
            }
        }
    )

    it('reject a key of no supported algorithm', () => {
        const key = bytesToBase64(new Uint8Array(33))

        expect(() => toSpkiPublicKey(key)).toThrow(
            'A public key of 33 bytes is not'
        )
        expect(() => toRawPublicKey(key)).toThrow(
            'A public key of 33 bytes is not'
        )
    })
})

describe('publicKeysEqual', () => {
    it.each(ALGORITHMS)(
        'equates an $algorithm key in either format, but not another key',
        async ({ algorithm, rawPublicKeyLength }) => {
            const scheme = signingScheme(algorithm)
            const { publicKey } = await scheme.createKeyPair()
            const { publicKey: otherPublicKey } = await scheme.createKeyPair()
            const rawPublicKey = rawOf(publicKey, rawPublicKeyLength)

            expect(publicKeysEqual(rawPublicKey, publicKey)).toBe(true)
            expect(publicKeysEqual(publicKey, rawPublicKey)).toBe(true)
            expect(publicKeysEqual(publicKey, otherPublicKey)).toBe(false)
            expect(
                publicKeysEqual(
                    rawPublicKey,
                    rawOf(otherPublicKey, rawPublicKeyLength)
                )
            ).toBe(false)
        }
    )

    it('equates a value that is not a public key only with itself', async () => {
        const { publicKey } = await signingScheme('ed25519').createKeyPair()

        expect(publicKeysEqual('not a key', 'not a key')).toBe(true)
        expect(publicKeysEqual('not a key', 'not a key either')).toBe(false)
        expect(publicKeysEqual('not a key', publicKey)).toBe(false)
    })
})
