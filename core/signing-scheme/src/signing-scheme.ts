// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { base64ToBytes, bytesToBase64 } from '@canton-network/core-types'
import nacl from 'tweetnacl'

/**
 * A base64 public key: DER X.509 SubjectPublicKeyInfo (SPKI), Canton's
 * `DER_X509_SUBJECT_PUBLIC_KEY_INFO`, or a raw Ed25519 key, as the synchronous
 * API creates those. The signing scheme returns SPKI keys and accepts both.
 */
export type PublicKey = string
/**
 * A base64 private key in DER PKCS#8 PrivateKeyInfo, Canton's
 * `DER_PKCS8_PRIVATE_KEY_INFO`. It holds only the seed, in the v1 form of
 * RFC 8410 for Ed25519 and the seed-only form of RFC 9881 for ML-DSA. The
 * signing scheme creates these. Ed25519 also accepts a raw 32-byte seed, and
 * the 64-byte private key of the synchronous API (seed followed by public key).
 */
export type PrivateKey = string

export interface KeyPair {
    publicKey: PublicKey
    privateKey: PrivateKey
}

/** Signing algorithms this package creates keys and signs with. ML-DSA (FIPS 204) is post-quantum. */
export type LocalSigningAlgorithm = 'ed25519' | 'ml-dsa-65'

/**
 * Signing algorithms Canton supports. This package creates keys and signs only
 * for a {@link LocalSigningAlgorithm}. For ECDSA it only recognises public keys,
 * such as those a KMS holds.
 */
export type SigningAlgorithm =
    | LocalSigningAlgorithm
    | 'ecdsa-p256'
    | 'ecdsa-p384'
    | 'ecdsa-secp256k1'

/** Whether this package creates keys and signs with an algorithm. */
export const isLocalSigningAlgorithm = (
    algorithm: SigningAlgorithm
): algorithm is LocalSigningAlgorithm => Object.hasOwn(ALGORITHMS, algorithm)

/**
 * Key generation, signing and verification with one signing algorithm.
 *
 * Keys and signatures are base64; see {@link PublicKey} and {@link PrivateKey}
 * for their formats.
 */
export interface SigningScheme {
    /** Creates a random key pair. */
    createKeyPair(): Promise<KeyPair>
    /** Derives the public key from a private key. */
    getPublicKeyFromPrivate(privateKey: PrivateKey): Promise<PublicKey>
    /** Signs a base64 transaction hash. */
    signTransactionHash(txHash: string, privateKey: PrivateKey): Promise<string>
    /** Signs the UTF-8 encoding of a message. */
    signMessage(message: string, privateKey: PrivateKey): Promise<string>
    /** Verifies a signature of a base64 transaction hash. */
    verifySignedTxHash(
        txHash: string,
        publicKey: PublicKey,
        signature: string
    ): Promise<boolean>
}

const SEED_LENGTH = 32
const PUBLIC_KEY_FINGERPRINT_HASH_PURPOSE = 12
const SHA_256_MULTIHASH_PREFIX = Uint8Array.from([0x12, 0x20])

/** An implementation of an algorithm; public keys are raw. */
interface Implementation {
    publicKeyFromSeed(seed: Uint8Array): Promise<Uint8Array>
    sign(message: Uint8Array, seed: Uint8Array): Promise<Uint8Array>
    verify(
        signature: Uint8Array,
        message: Uint8Array,
        publicKey: Uint8Array
    ): Promise<boolean>
}

/** The public keys of an algorithm. */
interface PublicKeyFormat {
    readonly name: string
    readonly publicKeyLength: number
    /** Whether a raw public key is accepted as input, as for the Ed25519 keys of the synchronous API. */
    readonly acceptsRawPublicKey: boolean
    /** DER prefix of a SubjectPublicKeyInfo holding the key; the raw key follows it. */
    readonly spkiPrefix: Uint8Array
}

interface Algorithm extends PublicKeyFormat {
    /** WebCrypto algorithm name. */
    readonly name: string
    /** How WebCrypto imports the private key. */
    readonly privateKeyImport: (seed: Uint8Array) => {
        format: 'pkcs8' | 'raw-seed'
        keyData: Uint8Array
    }
    /** DER prefix of a PKCS#8 PrivateKeyInfo holding the key; the seed follows it. */
    readonly pkcs8Prefix: Uint8Array
    /** Throws unless the private key is supported; returns its seed. */
    readonly seedFromPrivateKey: (privateKey: Uint8Array) => Uint8Array
    /** Pure-JS implementation, used when WebCrypto does not support the algorithm. */
    readonly fallback: () => Promise<Implementation>
}

const concat = (a: Uint8Array, b: Uint8Array): Uint8Array => {
    const result = new Uint8Array(a.length + b.length)
    result.set(a, 0)
    result.set(b, a.length)
    return result
}

const toSpki = (algorithm: PublicKeyFormat, rawPublicKey: Uint8Array) =>
    concat(algorithm.spkiPrefix, rawPublicKey)

/** Whether `bytes` are `prefix` followed by `length` more bytes. */
const hasPrefix = (prefix: Uint8Array, length: number, bytes: Uint8Array) =>
    bytes.length === prefix.length + length &&
    prefix.every((byte, i) => byte === bytes[i])

/** Whether a public key is a SubjectPublicKeyInfo of the algorithm. */
const isSpki = (algorithm: PublicKeyFormat, publicKey: Uint8Array) =>
    hasPrefix(algorithm.spkiPrefix, algorithm.publicKeyLength, publicKey)

const isRaw = (algorithm: PublicKeyFormat, publicKey: Uint8Array) =>
    algorithm.acceptsRawPublicKey &&
    publicKey.length === algorithm.publicKeyLength

/** Returns the raw public key of an SPKI public key, or of an accepted raw one. */
export const toRaw = (
    algorithm: PublicKeyFormat,
    publicKey: Uint8Array
): Uint8Array => {
    if (isRaw(algorithm, publicKey)) {
        return publicKey
    }
    if (isSpki(algorithm, publicKey)) {
        return publicKey.slice(algorithm.spkiPrefix.length)
    }
    throw new Error(
        `Not a supported ${algorithm.name} public key (${publicKey.length} bytes)`
    )
}

/** Returns the seed of a PKCS#8 private key. */
const seedOf = (
    name: string,
    pkcs8Prefix: Uint8Array,
    privateKey: Uint8Array
) => {
    if (!hasPrefix(pkcs8Prefix, SEED_LENGTH, privateKey)) {
        throw new Error(
            `Not a supported ${name} private key (${privateKey.length} bytes): expected PKCS#8 holding only the seed`
        )
    }
    return privateKey.slice(pkcs8Prefix.length)
}

const ED25519_PKCS8_PREFIX = Uint8Array.from([
    0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70,
    0x04, 0x22, 0x04, 0x20,
])

/** Ed25519 (RFC 8032, RFC 8410). */
export const ed25519: Algorithm = {
    name: 'Ed25519',
    privateKeyImport: (seed) => ({
        format: 'pkcs8',
        keyData: concat(ED25519_PKCS8_PREFIX, seed),
    }),
    publicKeyLength: nacl.sign.publicKeyLength,
    acceptsRawPublicKey: true,
    spkiPrefix: Uint8Array.from([
        0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00,
    ]),
    pkcs8Prefix: ED25519_PKCS8_PREFIX,
    seedFromPrivateKey: (privateKey) => {
        // The synchronous API's keys: a seed, or a seed followed by the public key
        if (privateKey.length === SEED_LENGTH) return privateKey
        if (privateKey.length === nacl.sign.secretKeyLength) {
            return privateKey.slice(0, SEED_LENGTH)
        }
        return seedOf('Ed25519', ED25519_PKCS8_PREFIX, privateKey)
    },
    fallback: async () => ({
        publicKeyFromSeed: async (seed) =>
            nacl.sign.keyPair.fromSeed(seed).publicKey,
        sign: async (message, seed) =>
            nacl.sign.detached(
                message,
                nacl.sign.keyPair.fromSeed(seed).secretKey
            ),
        // tweetnacl throws on a signature of the wrong length, WebCrypto returns false
        verify: async (signature, message, publicKey) =>
            signature.length === nacl.sign.signatureLength &&
            nacl.sign.detached.verify(message, signature, publicKey),
    }),
}

/** ML-DSA (FIPS 204, RFC 9881); private keys are PKCS#8 of the seed-only form. */
const mlDsa = ({
    name,
    noble,
    publicKeyLength,
    spkiPrefix,
    pkcs8Prefix,
}: {
    name: string
    noble: 'ml_dsa65'
    publicKeyLength: number
    spkiPrefix: number[]
    pkcs8Prefix: number[]
}): Algorithm => {
    const pkcs8 = Uint8Array.from(pkcs8Prefix)
    return {
        name,
        privateKeyImport: (seed) => ({ format: 'raw-seed', keyData: seed }),
        publicKeyLength,
        acceptsRawPublicKey: false,
        spkiPrefix: Uint8Array.from(spkiPrefix),
        pkcs8Prefix: pkcs8,
        seedFromPrivateKey: (privateKey) => seedOf(name, pkcs8, privateKey),
        fallback: async () => {
            const scheme = (await import('@noble/post-quantum/ml-dsa.js'))[
                noble
            ]
            return {
                publicKeyFromSeed: async (seed) =>
                    scheme.keygen(seed).publicKey,
                sign: async (message, seed) =>
                    scheme.sign(message, scheme.keygen(seed).secretKey),
                // noble throws on a signature of the wrong length, WebCrypto returns false
                verify: async (signature, message, publicKey) =>
                    signature.length === scheme.lengths.signature &&
                    scheme.verify(signature, message, publicKey),
            }
        },
    }
}

const ALGORITHMS: Record<LocalSigningAlgorithm, Algorithm> = {
    ed25519,
    'ml-dsa-65': mlDsa({
        name: 'ML-DSA-65',
        noble: 'ml_dsa65',
        publicKeyLength: 1952,
        spkiPrefix: [
            0x30, 0x82, 0x07, 0xb2, 0x30, 0x0b, 0x06, 0x09, 0x60, 0x86, 0x48,
            0x01, 0x65, 0x03, 0x04, 0x03, 0x12, 0x03, 0x82, 0x07, 0xa1, 0x00,
        ],
        // RFC 9881: the seed in a [0] context-specific tag
        pkcs8Prefix: [
            0x30, 0x34, 0x02, 0x01, 0x00, 0x30, 0x0b, 0x06, 0x09, 0x60, 0x86,
            0x48, 0x01, 0x65, 0x03, 0x04, 0x03, 0x12, 0x04, 0x22, 0x80, 0x20,
        ],
    }),
}

/**
 * ECDSA public keys of a curve: uncompressed points (RFC 5480), whose SPKI ends
 * with 0x04 and the coordinates x and y.
 */
const ecdsa = (
    name: string,
    coordinatesLength: number,
    spkiPrefix: number[]
): PublicKeyFormat => ({
    name,
    publicKeyLength: coordinatesLength,
    acceptsRawPublicKey: false,
    spkiPrefix: Uint8Array.from(spkiPrefix),
})

/** The public keys of every algorithm, including those only recognised. */
const PUBLIC_KEY_FORMATS: Record<SigningAlgorithm, PublicKeyFormat> = {
    ...ALGORITHMS,
    'ecdsa-p256': ecdsa(
        'ECDSA P-256',
        64,
        // id-ecPublicKey, prime256v1
        [
            0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d,
            0x02, 0x01, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01,
            0x07, 0x03, 0x42, 0x00, 0x04,
        ]
    ),
    'ecdsa-p384': ecdsa(
        'ECDSA P-384',
        96,
        // id-ecPublicKey, secp384r1
        [
            0x30, 0x76, 0x30, 0x10, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d,
            0x02, 0x01, 0x06, 0x05, 0x2b, 0x81, 0x04, 0x00, 0x22, 0x03, 0x62,
            0x00, 0x04,
        ]
    ),
    'ecdsa-secp256k1': ecdsa(
        'ECDSA secp256k1',
        64,
        // id-ecPublicKey, secp256k1
        [
            0x30, 0x56, 0x30, 0x10, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d,
            0x02, 0x01, 0x06, 0x05, 0x2b, 0x81, 0x04, 0x00, 0x0a, 0x03, 0x42,
            0x00, 0x04,
        ]
    ),
}

/**
 * `SubtleCrypto` with the "Modern Algorithms in WebCrypto" extensions
 * (https://wicg.github.io/webcrypto-modern-algos/), which TypeScript does not type yet.
 */
interface ModernSubtleCrypto {
    importKey(
        format: string,
        keyData: Uint8Array,
        algorithm: { name: string },
        extractable: boolean,
        usages: string[]
    ): Promise<unknown>
    getPublicKey(key: unknown, usages: string[]): Promise<unknown>
    exportKey(format: string, key: unknown): Promise<ArrayBuffer>
    sign(
        algorithm: { name: string },
        key: unknown,
        data: Uint8Array
    ): Promise<ArrayBuffer>
    verify(
        algorithm: { name: string },
        key: unknown,
        signature: Uint8Array,
        data: Uint8Array
    ): Promise<boolean>
}

/** The WebCrypto methods the implementation calls. */
const WEBCRYPTO_METHODS = [
    'importKey',
    'getPublicKey',
    'exportKey',
    'sign',
    'verify',
]

/**
 * Whether the platform's WebCrypto API supports the algorithm, detected with
 * `SubtleCrypto.supports`. See
 * https://developer.chrome.com/docs/modern-web-guidance/guides/security/digital-signatures#fallback_strategies
 */
const isWebCryptoSupported = (algorithm: Algorithm): boolean => {
    const subtleCrypto = (
        globalThis as {
            SubtleCrypto?: {
                supports?: (method: string, algorithm: string) => boolean
            }
        }
    ).SubtleCrypto
    return (
        globalThis.crypto?.subtle !== undefined &&
        typeof subtleCrypto?.supports === 'function' &&
        WEBCRYPTO_METHODS.every((method) =>
            subtleCrypto.supports?.(method, algorithm.name)
        )
    )
}

const webCrypto = (algorithm: Algorithm): Implementation => {
    const subtle = globalThis.crypto.subtle as unknown as ModernSubtleCrypto
    const params = { name: algorithm.name }
    const importPrivateKey = (seed: Uint8Array) => {
        const { format, keyData } = algorithm.privateKeyImport(seed)
        return subtle.importKey(format, keyData, params, false, ['sign'])
    }
    return {
        async publicKeyFromSeed(seed) {
            const publicKey = await subtle.getPublicKey(
                await importPrivateKey(seed),
                ['verify']
            )
            return new Uint8Array(
                await subtle.exportKey('raw-public', publicKey)
            )
        },
        async sign(message, seed) {
            return new Uint8Array(
                await subtle.sign(params, await importPrivateKey(seed), message)
            )
        },
        async verify(signature, message, publicKey) {
            const key = await subtle.importKey(
                'raw-public',
                publicKey,
                params,
                false,
                ['verify']
            )
            return subtle.verify(params, key, signature, message)
        },
    }
}

const implementation = (algorithm: Algorithm): Promise<Implementation> =>
    isWebCryptoSupported(algorithm)
        ? Promise.resolve(webCrypto(algorithm))
        : algorithm.fallback()

/**
 * Returns the signing scheme of an algorithm. It uses the platform's WebCrypto API
 * if it supports the algorithm, and a pure-JS implementation otherwise.
 */
export const signingScheme = (
    algorithm: LocalSigningAlgorithm
): SigningScheme => {
    if (!isLocalSigningAlgorithm(algorithm)) {
        throw new Error(`Unsupported signing algorithm: ${String(algorithm)}`)
    }
    const alg = ALGORITHMS[algorithm]
    const publicKeyFromSeed = async (seed: Uint8Array) =>
        bytesToBase64(
            toSpki(
                alg,
                await (await implementation(alg)).publicKeyFromSeed(seed)
            )
        )
    const sign = async (message: Uint8Array, privateKey: PrivateKey) => {
        const seed = alg.seedFromPrivateKey(base64ToBytes(privateKey))
        return bytesToBase64(
            await (await implementation(alg)).sign(message, seed)
        )
    }
    return {
        async createKeyPair() {
            const seed = globalThis.crypto.getRandomValues(
                new Uint8Array(SEED_LENGTH)
            )
            return {
                publicKey: await publicKeyFromSeed(seed),
                privateKey: bytesToBase64(concat(alg.pkcs8Prefix, seed)),
            }
        },
        getPublicKeyFromPrivate: async (privateKey) =>
            publicKeyFromSeed(
                alg.seedFromPrivateKey(base64ToBytes(privateKey))
            ),
        signTransactionHash: async (txHash, privateKey) =>
            sign(base64ToBytes(txHash), privateKey),
        signMessage: async (message, privateKey) =>
            sign(new TextEncoder().encode(message), privateKey),
        async verifySignedTxHash(txHash, publicKey, signature) {
            const rawPublicKey = toRaw(alg, base64ToBytes(publicKey))
            return (await implementation(alg)).verify(
                base64ToBytes(signature),
                base64ToBytes(txHash),
                rawPublicKey
            )
        },
    }
}

/**
 * Returns Canton's hex fingerprint of a public key, which also names the
 * namespace of a party the key owns. Canton hashes the key as given, except the
 * raw key of an Ed25519 SPKI key, to keep the fingerprints of keys from before it
 * stored them as SPKI (`getDataForFingerprint` in `Signing.scala`). Throws unless
 * the key is of a supported signing algorithm, before hashing anything.
 */
export const fingerprint = async (publicKey: PublicKey): Promise<string> => {
    signingAlgorithmOf(publicKey) // throws unless a supported key, before hashing
    const key = base64ToBytes(publicKey)
    const data = isSpki(ed25519, key)
        ? key.subarray(ed25519.spkiPrefix.length)
        : key
    // Hash purpose 12 (`PublicKeyFingerprint` in Canton's `HashPurpose.scala`), then the key
    const hashInput = new Uint8Array(4 + data.length)
    new DataView(hashInput.buffer).setUint32(
        0,
        PUBLIC_KEY_FINGERPRINT_HASH_PURPOSE
    )
    hashInput.set(data, 4)
    const hash = new Uint8Array(
        await globalThis.crypto.subtle.digest('SHA-256', hashInput)
    )
    return Array.from(concat(SHA_256_MULTIHASH_PREFIX, hash), (byte) =>
        byte.toString(16).padStart(2, '0')
    ).join('')
}

/**
 * Returns the signing algorithm of a public key, for example to pick the
 * signing scheme of a stored key pair.
 */
export const signingAlgorithmOf = (publicKey: PublicKey): SigningAlgorithm => {
    const key = base64ToBytes(publicKey)
    const algorithm = (
        Object.keys(PUBLIC_KEY_FORMATS) as SigningAlgorithm[]
    ).find(
        (name) =>
            isRaw(PUBLIC_KEY_FORMATS[name], key) ||
            isSpki(PUBLIC_KEY_FORMATS[name], key)
    )
    if (algorithm === undefined) {
        throw new Error(
            `A public key of ${key.length} bytes is not a key of a supported signing algorithm`
        )
    }
    return algorithm
}

/**
 * Converts a private key of `algorithm`, given in any format the signing scheme
 * accepts, to base64 DER PKCS#8 PrivateKeyInfo. That is the format the signing
 * scheme creates and the one Canton expects for
 * `CRYPTO_KEY_FORMAT_DER_PKCS8_PRIVATE_KEY_INFO`. Throws unless the key is a
 * private key of `algorithm`.
 */
export const toPkcs8PrivateKey = (
    privateKey: PrivateKey,
    algorithm: LocalSigningAlgorithm
): PrivateKey => {
    if (!isLocalSigningAlgorithm(algorithm)) {
        throw new Error(`Unsupported signing algorithm: ${String(algorithm)}`)
    }
    const alg = ALGORITHMS[algorithm]
    return bytesToBase64(
        concat(
            alg.pkcs8Prefix,
            alg.seedFromPrivateKey(base64ToBytes(privateKey))
        )
    )
}

/**
 * Returns the base64 DER X.509 SubjectPublicKeyInfo (SPKI) of a public key. This
 * is the format of the signing scheme and the one Canton expects for
 * `CRYPTO_KEY_FORMAT_DER_X509_SUBJECT_PUBLIC_KEY_INFO`. Throws unless the key is
 * of a supported signing algorithm.
 */
export const toSpkiPublicKey = (publicKey: PublicKey): PublicKey => {
    const algorithm = PUBLIC_KEY_FORMATS[signingAlgorithmOf(publicKey)]
    return bytesToBase64(
        toSpki(algorithm, toRaw(algorithm, base64ToBytes(publicKey)))
    )
}

/**
 * Returns the base64 raw form of an Ed25519 public key, raw or SPKI, for
 * stores and signing providers that hold Ed25519 keys raw. Throws for a key of
 * another algorithm.
 */
export const ed25519RawPublicKey = (publicKey: PublicKey): PublicKey =>
    bytesToBase64(toRaw(ed25519, base64ToBytes(publicKey)))

/**
 * Whether two public keys are the same key, which is when Canton gives them the
 * same {@link fingerprint}; an Ed25519 key is the same in either format. A
 * value that is not base64 only equals itself.
 */
export const publicKeysEqual = async (
    a: PublicKey,
    b: PublicKey
): Promise<boolean> => {
    if (a === b) return true
    try {
        return (await fingerprint(a)) === (await fingerprint(b))
    } catch {
        return false
    }
}
