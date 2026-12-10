// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    base64ToBytes,
    bytesToBase64,
    fingerprintPublicKey,
} from '@canton-network/core-types'
import nacl from 'tweetnacl'

import type { KeyPair } from './index.ts'

/** Signing algorithms. ML-DSA (FIPS 204) is post-quantum. */
export type SigningAlgorithm = 'ed25519' | 'ml-dsa-65'

/**
 * Key generation, signing and verification with one signing algorithm.
 *
 * Keys and signatures are base64. Public keys are DER X.509 SubjectPublicKeyInfo
 * (SPKI), Canton's `DER_X509_SUBJECT_PUBLIC_KEY_INFO`; where a public key is an
 * input, the raw key is accepted too, as the synchronous API creates raw Ed25519
 * keys. The private key is the 32-byte seed the key pair is derived from; Ed25519
 * also accepts the 64-byte private key of the synchronous API (seed followed by
 * public key).
 */
export interface SigningScheme {
    /** Creates a random key pair. */
    createKeyPair(): Promise<KeyPair>
    /** Derives the public key from a private key. */
    getPublicKeyFromPrivate(privateKey: string): Promise<string>
    /** Signs a base64 transaction hash. */
    signTransactionHash(txHash: string, privateKey: string): Promise<string>
    /** Signs the UTF-8 encoding of a message. */
    signMessage(message: string, privateKey: string): Promise<string>
    /** Verifies a signature of a base64 transaction hash. */
    verifySignedTxHash(
        txHash: string,
        publicKey: string,
        signature: string
    ): Promise<boolean>
}

const SEED_LENGTH = 32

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

interface Algorithm {
    /** WebCrypto algorithm name. */
    readonly name: string
    /** How WebCrypto imports the private key. */
    readonly privateKeyImport: (seed: Uint8Array) => {
        format: 'pkcs8' | 'raw-seed'
        keyData: Uint8Array
    }
    readonly publicKeyLength: number
    /** DER prefix of a SubjectPublicKeyInfo holding the key; the raw key follows it. */
    readonly spkiPrefix: Uint8Array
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

const toSpki = (algorithm: Algorithm, rawPublicKey: Uint8Array) =>
    concat(algorithm.spkiPrefix, rawPublicKey)

/** Whether a public key is a SubjectPublicKeyInfo of the algorithm. */
const isSpki = (algorithm: Algorithm, publicKey: Uint8Array) =>
    publicKey.length ===
        algorithm.spkiPrefix.length + algorithm.publicKeyLength &&
    algorithm.spkiPrefix.every((byte, i) => byte === publicKey[i])

/** Returns the raw public key of a public key in either format. */
export const toRaw = (
    algorithm: Algorithm,
    publicKey: Uint8Array
): Uint8Array => {
    const { name, publicKeyLength, spkiPrefix } = algorithm
    if (publicKey.length === publicKeyLength) {
        return publicKey
    }
    if (isSpki(algorithm, publicKey)) {
        return publicKey.slice(spkiPrefix.length)
    }
    throw new Error(
        `${name} public key must be raw (${publicKeyLength} bytes) or DER X.509 SubjectPublicKeyInfo (${spkiPrefix.length + publicKeyLength} bytes)`
    )
}

const checkSeedLength = (name: string, seed: Uint8Array) => {
    if (seed.length !== SEED_LENGTH) {
        throw new Error(
            `${name} seed must be ${SEED_LENGTH} bytes, got ${seed.length}`
        )
    }
}

/** Ed25519 (RFC 8032, RFC 8410). */
export const ed25519: Algorithm = {
    name: 'Ed25519',
    privateKeyImport: (seed) => ({
        format: 'pkcs8',
        keyData: concat(
            Uint8Array.from([
                0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b,
                0x65, 0x70, 0x04, 0x22, 0x04, 0x20,
            ]),
            seed
        ),
    }),
    publicKeyLength: nacl.sign.publicKeyLength,
    spkiPrefix: Uint8Array.from([
        0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00,
    ]),
    seedFromPrivateKey: (privateKey) => {
        // The synchronous API's private key: seed followed by public key
        if (privateKey.length === nacl.sign.secretKeyLength) {
            return privateKey.slice(0, SEED_LENGTH)
        }
        checkSeedLength('Ed25519', privateKey)
        return privateKey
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

/** ML-DSA (FIPS 204, RFC 9881). */
const mlDsa = ({
    name,
    noble,
    publicKeyLength,
    spkiPrefix,
}: {
    name: string
    noble: 'ml_dsa65'
    publicKeyLength: number
    spkiPrefix: number[]
}): Algorithm => ({
    name,
    privateKeyImport: (seed) => ({ format: 'raw-seed', keyData: seed }),
    publicKeyLength,
    spkiPrefix: Uint8Array.from(spkiPrefix),
    seedFromPrivateKey: (privateKey) => {
        checkSeedLength(name, privateKey)
        return privateKey
    },
    fallback: async () => {
        const scheme = (await import('@noble/post-quantum/ml-dsa.js'))[noble]
        return {
            publicKeyFromSeed: async (seed) => scheme.keygen(seed).publicKey,
            sign: async (message, seed) =>
                scheme.sign(message, scheme.keygen(seed).secretKey),
            // noble throws on a signature of the wrong length, WebCrypto returns false
            verify: async (signature, message, publicKey) =>
                signature.length === scheme.lengths.signature &&
                scheme.verify(signature, message, publicKey),
        }
    },
})

const ALGORITHMS: Record<SigningAlgorithm, Algorithm> = {
    ed25519,
    'ml-dsa-65': mlDsa({
        name: 'ML-DSA-65',
        noble: 'ml_dsa65',
        publicKeyLength: 1952,
        spkiPrefix: [
            0x30, 0x82, 0x07, 0xb2, 0x30, 0x0b, 0x06, 0x09, 0x60, 0x86, 0x48,
            0x01, 0x65, 0x03, 0x04, 0x03, 0x12, 0x03, 0x82, 0x07, 0xa1, 0x00,
        ],
    }),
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
export const signingScheme = (algorithm: SigningAlgorithm): SigningScheme => {
    const alg = ALGORITHMS[algorithm]
    const publicKeyFromSeed = async (seed: Uint8Array) =>
        bytesToBase64(
            toSpki(
                alg,
                await (await implementation(alg)).publicKeyFromSeed(seed)
            )
        )
    const sign = async (message: Uint8Array, privateKey: string) => {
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
                privateKey: bytesToBase64(seed),
            }
        },
        getPublicKeyFromPrivate: async (privateKey) =>
            publicKeyFromSeed(
                alg.seedFromPrivateKey(base64ToBytes(privateKey))
            ),
        signTransactionHash: async (txHash, privateKey) =>
            sign(base64ToBytes(txHash), privateKey),
        signMessage: (message, privateKey) =>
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
 * Returns Canton's hex fingerprint of a public key of any algorithm, which also
 * names the namespace of a party the key owns. Canton hashes the key as given,
 * except the raw key of an Ed25519 SPKI key, to keep the fingerprints of keys from
 * before it stored them as SPKI (`getDataForFingerprint` in `Signing.scala`).
 */
export const fingerprint = async (publicKey: string): Promise<string> => {
    const key = base64ToBytes(publicKey)
    return fingerprintPublicKey(
        isSpki(ed25519, key)
            ? bytesToBase64(key.subarray(ed25519.spkiPrefix.length))
            : publicKey
    )
}

/**
 * Returns the signing algorithm of a raw or SPKI public key, for example to pick
 * the signing scheme of a stored key pair, whose private key alone does not tell
 * (every algorithm uses a 32-byte seed).
 */
export const signingAlgorithmOf = (publicKey: string): SigningAlgorithm => {
    const key = base64ToBytes(publicKey)
    const algorithm = (Object.keys(ALGORITHMS) as SigningAlgorithm[]).find(
        (name) =>
            key.length === ALGORITHMS[name].publicKeyLength ||
            isSpki(ALGORITHMS[name], key)
    )
    if (algorithm === undefined) {
        throw new Error(
            `A public key of ${key.length} bytes is not a raw or SPKI key of a supported signing algorithm`
        )
    }
    return algorithm
}

/** Returns a raw or SPKI public key as SPKI, the format of the signing scheme and Canton. */
export const toSpkiPublicKey = (publicKey: string): string => {
    const algorithm = ALGORITHMS[signingAlgorithmOf(publicKey)]
    return bytesToBase64(
        toSpki(algorithm, toRaw(algorithm, base64ToBytes(publicKey)))
    )
}

/** Returns a raw or SPKI public key as the raw key. */
export const toRawPublicKey = (publicKey: string): string => {
    const algorithm = ALGORITHMS[signingAlgorithmOf(publicKey)]
    return bytesToBase64(toRaw(algorithm, base64ToBytes(publicKey)))
}

/**
 * Whether two public keys are the same key, raw or SPKI. A value that is not a
 * public key of a supported algorithm only equals itself.
 */
export const publicKeysEqual = (a: string, b: string): boolean => {
    if (a === b) return true
    try {
        return toSpkiPublicKey(a) === toSpkiPublicKey(b)
    } catch {
        return false
    }
}
