// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { base64ToBytes, bytesToBase64 } from '@canton-network/core-types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
    createKeyPair,
    getPublicKeyFromPrivate,
    signMessage,
    signTransactionHash,
    verifySignedTxHash,
} from './ed25519-sync.ts'
import {
    ed25519RawPublicKey,
    fingerprint,
    publicKeysEqual,
    signingAlgorithmOf,
    signingScheme,
    toPkcs8PrivateKey,
    toSpkiPublicKey,
    type LocalSigningAlgorithm,
    type SigningScheme,
} from './signing-scheme.ts'

const TX_HASH = 'iL6weD45T2EoaZutQpBjdKtkGX0mDbBbsM/utRi6OsI='

/** The raw key at the end of an SPKI public key. */
const rawOf = (spkiPublicKey: string, rawLength: number) =>
    bytesToBase64(base64ToBytes(spkiPublicKey).subarray(-rawLength))

/** Makes the scheme pick its pure-JS fallback, until the globals are unstubbed. */
const useFallback = () =>
    vi.stubGlobal('SubtleCrypto', { supports: () => false })

const IMPLEMENTATIONS = [
    ['WebCrypto', () => {}],
    ['pure-JS fallback', useFallback],
] as const

afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

const ALGORITHMS: {
    algorithm: LocalSigningAlgorithm
    spkiPublicKeyLength: number
    pkcs8PrivateKeyLength: number
    signatureLength: number
}[] = [
    {
        algorithm: 'ed25519',
        spkiPublicKeyLength: 44,
        pkcs8PrivateKeyLength: 48,
        signatureLength: 64,
    },
    {
        algorithm: 'ml-dsa-65',
        spkiPublicKeyLength: 1974,
        pkcs8PrivateKeyLength: 54,
        signatureLength: 3309,
    },
]

/** The PKCS#8 private key of a scheme with a seed of 32 `byte`s. */
const privateKeyOf = async (scheme: SigningScheme, byte: number) => {
    const { privateKey } = await scheme.createKeyPair()
    const prefix = base64ToBytes(privateKey).subarray(0, -32)
    return bytesToBase64(
        Uint8Array.from([...prefix, ...new Uint8Array(32).fill(byte)])
    )
}

describe.each(ALGORITHMS)(
    '$algorithm',
    ({
        algorithm,
        spkiPublicKeyLength,
        pkcs8PrivateKeyLength,
        signatureLength,
    }) => {
        const scheme = signingScheme(algorithm)

        describe.each(IMPLEMENTATIONS)('%s', (_name, setUp) => {
            beforeEach(setUp)

            it('derives an SPKI public key', async () => {
                const publicKey = await scheme.getPublicKeyFromPrivate(
                    await privateKeyOf(scheme, 3)
                )

                expect(base64ToBytes(publicKey)).toHaveLength(
                    spkiPublicKeyLength
                )
            })

            it('signs and verifies', async () => {
                const { publicKey, privateKey } = await scheme.createKeyPair()
                const signature = await scheme.signTransactionHash(
                    TX_HASH,
                    privateKey
                )

                expect(base64ToBytes(privateKey)).toHaveLength(
                    pkcs8PrivateKeyLength
                )
                expect(base64ToBytes(signature)).toHaveLength(signatureLength)
                expect(await scheme.getPublicKeyFromPrivate(privateKey)).toBe(
                    publicKey
                )
                expect(
                    await scheme.verifySignedTxHash(
                        TX_HASH,
                        publicKey,
                        signature
                    )
                ).toBe(true)
            })

            it('signs the UTF-8 encoding of a message', async () => {
                const message = 'Grüezi 👋'
                const { publicKey, privateKey } = await scheme.createKeyPair()
                const signature = await scheme.signMessage(message, privateKey)

                expect(
                    await scheme.verifySignedTxHash(
                        bytesToBase64(new TextEncoder().encode(message)),
                        publicKey,
                        signature
                    )
                ).toBe(true)
            })

            it('is rejected with a different public key', async () => {
                const { privateKey } = await scheme.createKeyPair()
                const { publicKey: otherPublicKey } =
                    await scheme.createKeyPair()
                const signature = await scheme.signTransactionHash(
                    TX_HASH,
                    privateKey
                )

                expect(
                    await scheme.verifySignedTxHash(
                        TX_HASH,
                        otherPublicKey,
                        signature
                    )
                ).toBe(false)
            })

            it('rejects a signature of the wrong length', async () => {
                const { publicKey } = await scheme.createKeyPair()

                expect(
                    await scheme.verifySignedTxHash(
                        TX_HASH,
                        publicKey,
                        bytesToBase64(new Uint8Array(10))
                    )
                ).toBe(false)
            })

            const tooLongPrivateKey = bytesToBase64(new Uint8Array(33))

            it.each<[string, () => Promise<unknown>]>([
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
                ],
                [
                    'a private key of the wrong length when signing',
                    () =>
                        scheme.signTransactionHash(TX_HASH, tooLongPrivateKey),
                ],
                [
                    'a private key of the wrong length when deriving the public key',
                    () => scheme.getPublicKeyFromPrivate(tooLongPrivateKey),
                ],
            ])('rejects %s', async (_case, call) => {
                await expect(call()).rejects.toThrow()
            })

            it('rejects a transaction hash that is not base64', async () => {
                await expect(
                    scheme.signTransactionHash(
                        'not base64!',
                        await privateKeyOf(scheme, 1)
                    )
                ).rejects.toThrow('Invalid Base64 value')
            })
        })

        it('converts its own private keys to themselves as PKCS#8', async () => {
            const { privateKey } = await scheme.createKeyPair()

            expect(toPkcs8PrivateKey(privateKey, algorithm)).toBe(privateKey)
        })

        describe('implementation selection', () => {
            it.each([
                ['uses WebCrypto when it supports the algorithm', () => {}, 1],
                [
                    'falls back when SubtleCrypto.supports is missing',
                    () => vi.stubGlobal('SubtleCrypto', {}),
                    0,
                ],
                [
                    'falls back when the algorithm is not supported',
                    useFallback,
                    0,
                ],
                [
                    'falls back for every operation when WebCrypto lacks one method',
                    () =>
                        vi.stubGlobal('SubtleCrypto', {
                            supports: (method: string) =>
                                method !== 'getPublicKey',
                        }),
                    0,
                ],
            ] as const)('%s', async (_case, setUp, webCryptoSignCalls) => {
                const sign = vi.spyOn(globalThis.crypto.subtle, 'sign')
                setUp()
                const { privateKey } = await scheme.createKeyPair()
                await scheme.signTransactionHash(TX_HASH, privateKey)

                expect(sign).toHaveBeenCalledTimes(webCryptoSignCalls)
            })
        })

        describe('WebCrypto and pure-JS interoperability', () => {
            it('derive the same public key from a private key', async () => {
                const privateKey = await privateKeyOf(scheme, 42)
                const webCryptoPublicKey =
                    await scheme.getPublicKeyFromPrivate(privateKey)

                useFallback()
                expect(await scheme.getPublicKeyFromPrivate(privateKey)).toBe(
                    webCryptoPublicKey
                )
            })

            it("verify each other's signatures", async () => {
                const { publicKey, privateKey } = await scheme.createKeyPair()
                const webCryptoSignature = await scheme.signTransactionHash(
                    TX_HASH,
                    privateKey
                )

                useFallback()
                const fallbackSignature = await scheme.signTransactionHash(
                    TX_HASH,
                    privateKey
                )
                expect(
                    await scheme.verifySignedTxHash(
                        TX_HASH,
                        publicKey,
                        webCryptoSignature
                    )
                ).toBe(true)

                vi.unstubAllGlobals()
                expect(
                    await scheme.verifySignedTxHash(
                        TX_HASH,
                        publicKey,
                        fallbackSignature
                    )
                ).toBe(true)
            })
        })
    }
)

describe.each(IMPLEMENTATIONS)(
    'ed25519 with the synchronous API (%s)',
    (_name, setUp) => {
        const scheme = signingScheme('ed25519')

        beforeEach(setUp)

        it('accepts keys from the synchronous API and their seeds', async () => {
            const legacy = createKeyPair()
            const seed = bytesToBase64(
                base64ToBytes(legacy.privateKey).subarray(0, 32)
            )
            const signature = signTransactionHash(TX_HASH, legacy.privateKey)

            expect(
                rawOf(
                    await scheme.getPublicKeyFromPrivate(legacy.privateKey),
                    32
                )
            ).toBe(legacy.publicKey)
            for (const privateKey of [legacy.privateKey, seed]) {
                expect(
                    await scheme.signTransactionHash(TX_HASH, privateKey)
                ).toBe(signature)
            }
            expect(await scheme.signMessage('hello', legacy.privateKey)).toBe(
                signMessage('hello', legacy.privateKey)
            )
            expect(
                await scheme.verifySignedTxHash(
                    TX_HASH,
                    legacy.publicKey,
                    signature
                )
            ).toBe(true)
        })

        it('creates keys the synchronous API accepts', async () => {
            const { publicKey, privateKey } = await scheme.createKeyPair()
            const signature = await scheme.signTransactionHash(
                TX_HASH,
                privateKey
            )

            expect(getPublicKeyFromPrivate(privateKey)).toBe(
                rawOf(publicKey, 32)
            )
            expect(signTransactionHash(TX_HASH, privateKey)).toBe(signature)
            expect(signMessage('hello', privateKey)).toBe(
                await scheme.signMessage('hello', privateKey)
            )
            expect(verifySignedTxHash(TX_HASH, publicKey, signature)).toBe(true)
        })
    }
)

describe('a bare ML-DSA-65 seed', () => {
    it('is not accepted', async () => {
        await expect(
            signingScheme('ml-dsa-65').signTransactionHash(
                TX_HASH,
                bytesToBase64(new Uint8Array(32).fill(1))
            )
        ).rejects.toThrow('Not a supported ML-DSA-65 private key')
    })
})

describe('a PKCS#8 private key of another algorithm', () => {
    it.each<[LocalSigningAlgorithm, LocalSigningAlgorithm]>([
        ['ed25519', 'ml-dsa-65'],
        ['ml-dsa-65', 'ed25519'],
    ])('is rejected by %s', async (algorithm, otherAlgorithm) => {
        const { privateKey } =
            await signingScheme(otherAlgorithm).createKeyPair()

        await expect(
            signingScheme(algorithm).signTransactionHash(TX_HASH, privateKey)
        ).rejects.toThrow()
    })
})

describe('a raw ML-DSA-65 public key', () => {
    it('is not accepted', async () => {
        const scheme = signingScheme('ml-dsa-65')
        const { publicKey, privateKey } = await scheme.createKeyPair()
        const rawPublicKey = rawOf(publicKey, 1952)
        const signature = await scheme.signTransactionHash(TX_HASH, privateKey)

        await expect(
            scheme.verifySignedTxHash(TX_HASH, rawPublicKey, signature)
        ).rejects.toThrow()
        expect(() => signingAlgorithmOf(rawPublicKey)).toThrow()
    })
})

describe('fingerprint', () => {
    it('hashes the raw Ed25519 key, as Canton does, in either format', async () => {
        // From https://docs.canton.network/appdev/deep-dives/external-signing-topology#3-fingerprint
        const rawPublicKey = '2RwUiIHVUVdulxzD8NKtPmIaaBqMer1A90rDjoklJPY='
        const spkiPublicKey =
            'MCowBQYDK2VwAyEA2RwUiIHVUVdulxzD8NKtPmIaaBqMer1A90rDjoklJPY='

        for (const publicKey of [rawPublicKey, spkiPublicKey]) {
            expect(await fingerprint(publicKey)).toBe(
                '1220205057e331cc8929dd217e2f8e63f503b7081773de60d01fb46839700bc5caaa'
            )
        }
    })

    it('hashes an ML-DSA-65 key as given', async () => {
        // Expected value computed with Node's SHA-256 over purpose 12 and the SPKI key
        const scheme = signingScheme('ml-dsa-65')
        const publicKey = await scheme.getPublicKeyFromPrivate(
            await privateKeyOf(scheme, 7)
        )

        expect(await fingerprint(publicKey)).toBe(
            '12205678e58538a33e1c2230bde5ad931bf84ae473accd321e6cf4a9922d37d1b1e9'
        )
    })
    it('throws for a value that is not a key of a supported algorithm', async () => {
        for (const bytes of [16, 33, 1952, 1024 * 1024]) {
            await expect(
                fingerprint(bytesToBase64(new Uint8Array(bytes)))
            ).rejects.toThrow('is not a key of a supported signing algorithm')
        }
        await expect(fingerprint('not base64!')).rejects.toThrow()
    })
})

describe('signingAlgorithmOf', () => {
    it.each(ALGORITHMS)(
        'detects $algorithm from an SPKI public key',
        async ({ algorithm }) => {
            const { publicKey } = await signingScheme(algorithm).createKeyPair()

            expect(signingAlgorithmOf(publicKey)).toBe(algorithm)
        }
    )

    it('detects ed25519 from a key of the synchronous API', () => {
        expect(signingAlgorithmOf(createKeyPair().publicKey)).toBe('ed25519')
    })

    it('rejects a key of no supported algorithm', () => {
        expect(() =>
            signingAlgorithmOf(bytesToBase64(new Uint8Array(33)))
        ).toThrow()
    })
})

describe('toPkcs8PrivateKey', () => {
    it('converts every Ed25519 private key format to the same PKCS#8 key', () => {
        const legacy = createKeyPair()
        const seed = bytesToBase64(
            base64ToBytes(legacy.privateKey).subarray(0, 32)
        )
        const pkcs8 = toPkcs8PrivateKey(legacy.privateKey, 'ed25519')

        expect(toPkcs8PrivateKey(seed, 'ed25519')).toBe(pkcs8)
        expect(toPkcs8PrivateKey(pkcs8, 'ed25519')).toBe(pkcs8)
        expect(getPublicKeyFromPrivate(pkcs8)).toBe(legacy.publicKey)
    })

    it('rejects a bare ML-DSA-65 seed', () => {
        expect(() =>
            toPkcs8PrivateKey(
                bytesToBase64(new Uint8Array(32).fill(1)),
                'ml-dsa-65'
            )
        ).toThrow('Not a supported ML-DSA-65 private key')
    })

    it('rejects a PKCS#8 private key of another algorithm', async () => {
        const { privateKey } = await signingScheme('ml-dsa-65').createKeyPair()

        expect(() => toPkcs8PrivateKey(privateKey, 'ed25519')).toThrow(
            'Not a supported Ed25519 private key'
        )
    })
})

describe('toSpkiPublicKey', () => {
    it('converts an Ed25519 key from either format', async () => {
        const { publicKey } = await signingScheme('ed25519').createKeyPair()

        expect(toSpkiPublicKey(publicKey)).toBe(publicKey)
        expect(toSpkiPublicKey(rawOf(publicKey, 32))).toBe(publicKey)
    })

    it('converts an ML-DSA-65 SPKI key, but rejects its raw key', async () => {
        const { publicKey } = await signingScheme('ml-dsa-65').createKeyPair()

        expect(toSpkiPublicKey(publicKey)).toBe(publicKey)
        expect(() => toSpkiPublicKey(rawOf(publicKey, 1952))).toThrow()
    })

    it('rejects a key of no supported algorithm', () => {
        const key = bytesToBase64(new Uint8Array(33))

        expect(() => toSpkiPublicKey(key)).toThrow(
            'A public key of 33 bytes is not'
        )
    })
})

describe('ed25519RawPublicKey', () => {
    it('returns the raw key of an Ed25519 key in either format', async () => {
        const { publicKey } = await signingScheme('ed25519').createKeyPair()
        const rawPublicKey = rawOf(publicKey, 32)

        for (const key of [publicKey, rawPublicKey]) {
            expect(ed25519RawPublicKey(key)).toBe(rawPublicKey)
        }
    })

    it('rejects an ML-DSA-65 key', async () => {
        const { publicKey } = await signingScheme('ml-dsa-65').createKeyPair()

        expect(() => ed25519RawPublicKey(publicKey)).toThrow(
            'Not a supported Ed25519 public key'
        )
    })
})

describe('publicKeysEqual', () => {
    it('equates an Ed25519 key in either format, but not another key', async () => {
        const scheme = signingScheme('ed25519')
        const { publicKey } = await scheme.createKeyPair()
        const { publicKey: otherPublicKey } = await scheme.createKeyPair()
        const rawPublicKey = rawOf(publicKey, 32)

        expect(await publicKeysEqual(rawPublicKey, publicKey)).toBe(true)
        expect(await publicKeysEqual(publicKey, rawPublicKey)).toBe(true)
        expect(await publicKeysEqual(publicKey, otherPublicKey)).toBe(false)
        expect(
            await publicKeysEqual(rawPublicKey, rawOf(otherPublicKey, 32))
        ).toBe(false)
    })

    it('equates an ML-DSA-65 SPKI key only with itself', async () => {
        const scheme = signingScheme('ml-dsa-65')
        const { publicKey } = await scheme.createKeyPair()
        const { publicKey: otherPublicKey } = await scheme.createKeyPair()

        expect(await publicKeysEqual(publicKey, publicKey)).toBe(true)
        expect(await publicKeysEqual(publicKey, otherPublicKey)).toBe(false)
        expect(await publicKeysEqual(publicKey, rawOf(publicKey, 1952))).toBe(
            false
        )
    })

    it('equates a value that is not a public key only with itself', async () => {
        const { publicKey } = await signingScheme('ed25519').createKeyPair()

        expect(await publicKeysEqual('not a key', 'not a key')).toBe(true)
        expect(await publicKeysEqual('not a key', 'not a key either')).toBe(
            false
        )
        expect(await publicKeysEqual('not a key', publicKey)).toBe(false)
    })
})
