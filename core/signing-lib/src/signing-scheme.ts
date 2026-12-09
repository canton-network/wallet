// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { base64ToBytes, bytesToBase64 } from '@canton-network/core-types'
import { getLogger } from '@logtape/logtape'
import nacl from 'tweetnacl'

import type { KeyPair } from './index.ts'

const logger = getLogger(['core', 'signing-lib', 'signing-scheme'])

/**
 * Signing algorithms. Keys and signatures are base64; the private key is always the
 * 32-byte seed the key pair is derived from.
 *
 * | Algorithm   | Public key                                 | Signature  |
 * | ----------- | ------------------------------------------ | ---------- |
 * | `ed25519`   | raw, 32 bytes                              | 64 bytes   |
 * | `ml-dsa-65` | DER X.509 SubjectPublicKeyInfo, 1974 bytes | 3309 bytes |
 *
 * ML-DSA (FIPS 204) is post-quantum.
 */
export type SigningAlgorithm = 'ed25519' | 'ml-dsa-65'

/**
 * Key generation, signing and verification with one signing algorithm.
 *
 * Ed25519 methods also accept the 64-byte private key of the synchronous API
 * (seed followed by public key).
 */
export interface SigningScheme {
    /**
     * Creates a key pair whose private key is the seed.
     * @param options.seed optional 32-byte seed for deterministic key generation
     */
    createKeyPair(options?: { seed?: Uint8Array }): Promise<KeyPair>
    /** Derives the base64 public key from a base64 private key. */
    getPublicKeyFromPrivate(privateKey: string): Promise<string>
    /** Signs a base64 transaction hash and returns the base64 signature. */
    signTransactionHash(txHash: string, privateKey: string): Promise<string>
    /** Signs the UTF-8 encoding of a message and returns the base64 signature. */
    signMessage(message: string, privateKey: string): Promise<string>
    verifySignedTxHash(
        txHash: string,
        publicKey: string,
        signature: string
    ): Promise<boolean>
}

const SEED_LENGTH = 32

/** An implementation of an algorithm, with keys in the algorithm's encoding. */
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
    /** WebCrypto export format of the public key. */
    readonly publicKeyFormat: 'raw' | 'spki'
    /** Throws unless the public key is well-formed. */
    readonly checkPublicKey: (publicKey: Uint8Array) => void
    /** Throws unless the private key is supported; returns its seed. */
    readonly seedFromPrivateKey: (privateKey: Uint8Array) => Uint8Array
    /** Pure-JS implementation, used for operations WebCrypto does not support. */
    readonly fallback: () => Promise<Implementation>
}

/** DER PKCS #8 prefix of an Ed25519 private key (RFC 8410); the seed follows it. */
const ED25519_PKCS8_PREFIX = Uint8Array.from([
    0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70,
    0x04, 0x22, 0x04, 0x20,
])

const checkSeedLength = (name: string, privateKey: Uint8Array) => {
    if (privateKey.length !== SEED_LENGTH) {
        throw new Error(
            `${name} private key must be a ${SEED_LENGTH}-byte seed, got ${privateKey.length} bytes`
        )
    }
}

/** Ed25519 (RFC 8032) with raw public keys. */
const ed25519: Algorithm = {
    name: 'Ed25519',
    privateKeyImport: (seed) => {
        const keyData = new Uint8Array(
            ED25519_PKCS8_PREFIX.length + seed.length
        )
        keyData.set(ED25519_PKCS8_PREFIX, 0)
        keyData.set(seed, ED25519_PKCS8_PREFIX.length)
        return { format: 'pkcs8', keyData }
    },
    publicKeyFormat: 'raw',
    checkPublicKey: (publicKey) => {
        if (publicKey.length !== nacl.sign.publicKeyLength) {
            throw new Error(
                `Ed25519 public key must be ${nacl.sign.publicKeyLength} bytes, got ${publicKey.length}`
            )
        }
    },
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

/**
 * ML-DSA (FIPS 204). The private key is the seed; the public key is a DER X.509
 * SubjectPublicKeyInfo (RFC 9881), i.e. `spkiPrefix` followed by the raw key.
 */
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
}): Algorithm => {
    const prefix = Uint8Array.from(spkiPrefix)
    const toDer = (rawPublicKey: Uint8Array): Uint8Array => {
        const der = new Uint8Array(prefix.length + rawPublicKey.length)
        der.set(prefix, 0)
        der.set(rawPublicKey, prefix.length)
        return der
    }
    const checkPublicKey = (publicKey: Uint8Array) => {
        if (
            publicKey.length !== prefix.length + publicKeyLength ||
            !prefix.every((byte, i) => byte === publicKey[i])
        ) {
            throw new Error(`Not a DER X.509 SubjectPublicKeyInfo ${name} key`)
        }
    }
    return {
        name,
        privateKeyImport: (seed) => ({ format: 'raw-seed', keyData: seed }),
        publicKeyFormat: 'spki',
        checkPublicKey,
        seedFromPrivateKey: (privateKey) => {
            checkSeedLength(name, privateKey)
            return privateKey
        },
        fallback: async () => {
            const scheme = (await import('@noble/post-quantum/ml-dsa.js'))[
                noble
            ]
            return {
                publicKeyFromSeed: async (seed) =>
                    toDer(scheme.keygen(seed).publicKey),
                sign: async (message, seed) =>
                    scheme.sign(message, scheme.keygen(seed).secretKey),
                verify: async (signature, message, publicKey) =>
                    scheme.verify(
                        signature,
                        message,
                        publicKey.subarray(prefix.length)
                    ),
            }
        },
    }
}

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
            return new Uint8Array(
                await subtle.exportKey(algorithm.publicKeyFormat, publicKey)
            )
        },
        async sign(message, seed) {
            return new Uint8Array(
                await subtle.sign(params, await importPrivateKey(seed), message)
            )
        },
        async verify(signature, message, publicKey) {
            const key = await subtle.importKey(
                algorithm.publicKeyFormat,
                publicKey,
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
    const publicKeyFromSeed = async (seed: Uint8Array) =>
        bytesToBase64(
            await (
                await implementation(alg, 'publicKeyFromSeed')
            ).publicKeyFromSeed(seed)
        )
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
                publicKey: await publicKeyFromSeed(seed),
                privateKey: bytesToBase64(seed),
            }
        },
        getPublicKeyFromPrivate: (privateKey) =>
            publicKeyFromSeed(
                alg.seedFromPrivateKey(base64ToBytes(privateKey))
            ),
        signTransactionHash: (txHash, privateKey) =>
            sign(base64ToBytes(txHash), privateKey),
        signMessage: (message, privateKey) =>
            sign(new TextEncoder().encode(message), privateKey),
        async verifySignedTxHash(txHash, publicKey, signature) {
            const publicKeyBytes = base64ToBytes(publicKey)
            alg.checkPublicKey(publicKeyBytes)
            return (await implementation(alg, 'verify')).verify(
                base64ToBytes(signature),
                base64ToBytes(txHash),
                publicKeyBytes
            )
        },
    }
}
