// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { base64ToBytes, bytesToBase64 } from '@canton-network/core-types'
import { getLogger } from '@logtape/logtape'
import nacl from 'tweetnacl'

import type { KeyPair } from './index.ts'

const logger = getLogger(['core', 'signing-lib', 'signing-scheme'])

/**
 * Signing algorithms. ML-DSA (FIPS 204) is post-quantum.
 *
 * Keys and signatures are base64. The private key is the 32-byte seed the key pair
 * is derived from; Ed25519 also accepts the 64-byte private key of the synchronous
 * API (seed followed by public key).
 */
export type SigningAlgorithm = 'ed25519' | 'ml-dsa-65'

/**
 * Public key encoding, as in Canton's `CryptoKeyFormat`: `spki` is a DER X.509
 * SubjectPublicKeyInfo (`DER_X509_SUBJECT_PUBLIC_KEY_INFO`), `raw` the bare key
 * (`RAW`). Canton accepts raw keys only for Ed25519, and migrates them to SPKI.
 *
 * | Algorithm   | `spki`     | `raw`      | Signature  |
 * | ----------- | ---------- | ---------- | ---------- |
 * | `ed25519`   | 44 bytes   | 32 bytes   | 64 bytes   |
 * | `ml-dsa-65` | 1974 bytes | 1952 bytes | 3309 bytes |
 */
export type PublicKeyFormat = 'spki' | 'raw'

export interface PublicKeyOptions {
    /** Defaults to `spki`. */
    publicKeyFormat?: PublicKeyFormat
}

/** Key generation, signing and verification with one signing algorithm. */
export interface SigningScheme {
    /**
     * Creates a key pair whose private key is the seed.
     * @param options.seed optional 32-byte seed for deterministic key generation
     */
    createKeyPair(
        options?: PublicKeyOptions & { seed?: Uint8Array }
    ): Promise<KeyPair>
    /** Derives the public key from a private key. */
    getPublicKeyFromPrivate(
        privateKey: string,
        options?: PublicKeyOptions
    ): Promise<string>
    /** Signs a base64 transaction hash. */
    signTransactionHash(txHash: string, privateKey: string): Promise<string>
    /** Signs the UTF-8 encoding of a message. */
    signMessage(message: string, privateKey: string): Promise<string>
    /** Verifies a signature of a base64 transaction hash; the public key may be in either format. */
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
    /** Pure-JS implementation, used for operations WebCrypto does not support. */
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

/** Returns the raw public key of a public key in either format. */
const toRaw = (algorithm: Algorithm, publicKey: Uint8Array): Uint8Array => {
    const { name, publicKeyLength, spkiPrefix } = algorithm
    if (publicKey.length === publicKeyLength) {
        return publicKey
    }
    if (
        publicKey.length === spkiPrefix.length + publicKeyLength &&
        spkiPrefix.every((byte, i) => byte === publicKey[i])
    ) {
        return publicKey.slice(spkiPrefix.length)
    }
    throw new Error(
        `${name} public key must be raw (${publicKeyLength} bytes) or DER X.509 SubjectPublicKeyInfo (${spkiPrefix.length + publicKeyLength} bytes)`
    )
}

const checkSeedLength = (name: string, privateKey: Uint8Array) => {
    if (privateKey.length !== SEED_LENGTH) {
        throw new Error(
            `${name} private key must be a ${SEED_LENGTH}-byte seed, got ${privateKey.length} bytes`
        )
    }
}

/** Ed25519 (RFC 8032, RFC 8410). */
const ed25519: Algorithm = {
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
        if (privateKey.length !== nacl.sign.secretKeyLength) {
            checkSeedLength('Ed25519', privateKey)
            return privateKey
        }
        // The synchronous API's private key: seed followed by public key
        const seed = privateKey.slice(0, SEED_LENGTH)
        const publicKey = nacl.sign.keyPair.fromSeed(seed).publicKey
        if (
            !publicKey.every((byte, i) => byte === privateKey[SEED_LENGTH + i])
        ) {
            throw new Error(
                'Ed25519 64-byte private key does not end with the public key of its seed'
            )
        }
        return seed
    },
    fallback: async () => ({
        publicKeyFromSeed: async (seed) =>
            nacl.sign.keyPair.fromSeed(seed).publicKey,
        sign: async (message, seed) =>
            nacl.sign.detached(
                message,
                nacl.sign.keyPair.fromSeed(seed).secretKey
            ),
        // tweetnacl throws on a signature of the wrong length; WebCrypto returns false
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
            verify: async (signature, message, publicKey) =>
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

type Operation = keyof Implementation

/** The WebCrypto methods each operation calls. */
const WEBCRYPTO_METHODS: Record<Operation, string[]> = {
    publicKeyFromSeed: ['importKey', 'getPublicKey', 'exportKey'],
    sign: ['importKey', 'sign'],
    verify: ['importKey', 'verify'],
}

/**
 * Whether the platform's WebCrypto API supports an operation with the algorithm,
 * detected with `SubtleCrypto.supports`. See
 * https://developer.chrome.com/docs/modern-web-guidance/guides/security/digital-signatures#fallback_strategies
 */
const isWebCryptoSupported = (
    algorithm: Algorithm,
    operation: Operation
): boolean => {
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
        WEBCRYPTO_METHODS[operation].every((method) =>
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
            // SPKI rather than raw: ML-DSA exports its raw key as 'raw-public', Ed25519 as 'raw'
            return toRaw(
                algorithm,
                new Uint8Array(await subtle.exportKey('spki', publicKey))
            )
        },
        async sign(message, seed) {
            return new Uint8Array(
                await subtle.sign(params, await importPrivateKey(seed), message)
            )
        },
        async verify(signature, message, publicKey) {
            const key = await subtle.importKey(
                'spki',
                toSpki(algorithm, publicKey),
                params,
                false,
                ['verify']
            )
            return subtle.verify(params, key, signature, message)
        },
    }
}

const implementation = (
    algorithm: Algorithm,
    operation: Operation
): Promise<Implementation> => {
    if (isWebCryptoSupported(algorithm, operation)) {
        return Promise.resolve(webCrypto(algorithm))
    }
    logger.debug(
        'WebCrypto does not support {operation} with {algorithm}, using the pure-JS implementation',
        { operation, algorithm: algorithm.name }
    )
    return algorithm.fallback()
}

/**
 * Returns the signing scheme of an algorithm. It uses the platform's WebCrypto API
 * for each operation it supports with the algorithm, and a pure-JS implementation
 * otherwise.
 */
export const signingScheme = (algorithm: SigningAlgorithm): SigningScheme => {
    const alg = ALGORITHMS[algorithm]
    const publicKeyFromSeed = async (
        seed: Uint8Array,
        { publicKeyFormat = 'spki' }: PublicKeyOptions = {}
    ) => {
        const rawPublicKey = await (
            await implementation(alg, 'publicKeyFromSeed')
        ).publicKeyFromSeed(seed)
        return bytesToBase64(
            publicKeyFormat === 'spki'
                ? toSpki(alg, rawPublicKey)
                : rawPublicKey
        )
    }
    const sign = async (message: Uint8Array, privateKey: string) => {
        const seed = alg.seedFromPrivateKey(base64ToBytes(privateKey))
        return bytesToBase64(
            await (await implementation(alg, 'sign')).sign(message, seed)
        )
    }
    return {
        async createKeyPair(options) {
            const seed =
                options?.seed ??
                globalThis.crypto.getRandomValues(new Uint8Array(SEED_LENGTH))
            if (seed.length !== SEED_LENGTH) {
                throw new Error(
                    `Seed must be ${SEED_LENGTH} bytes, got ${seed.length}`
                )
            }
            return {
                publicKey: await publicKeyFromSeed(seed, options),
                privateKey: bytesToBase64(seed),
            }
        },
        getPublicKeyFromPrivate: (privateKey, options) =>
            publicKeyFromSeed(
                alg.seedFromPrivateKey(base64ToBytes(privateKey)),
                options
            ),
        signTransactionHash: (txHash, privateKey) =>
            sign(base64ToBytes(txHash), privateKey),
        signMessage: (message, privateKey) =>
            sign(new TextEncoder().encode(message), privateKey),
        async verifySignedTxHash(txHash, publicKey, signature) {
            const rawPublicKey = toRaw(alg, base64ToBytes(publicKey))
            return (await implementation(alg, 'verify')).verify(
                base64ToBytes(signature),
                base64ToBytes(txHash),
                rawPublicKey
            )
        },
    }
}
