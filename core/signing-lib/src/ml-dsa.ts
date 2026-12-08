// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import naclUtil from 'tweetnacl-util'

import type { KeyPair } from './index.ts'

/**
 * Use the `@noble/post-quantum` when the
 * platform's WebCrypto API does not support ML-DSA-65. Defaults to true; set to
 * false to throw instead.
 */
export type MlDsaOptions = {
    fallback?: boolean
}

/** Raw ML-DSA-65 public key length in bytes (FIPS 204). */
export const ML_DSA_65_PUBLIC_KEY_LENGTH = 1952
/** ML-DSA-65 seed (private key) length in bytes. */
export const ML_DSA_65_SEED_LENGTH = 32

/**
 * DER prefix of an X.509 SubjectPublicKeyInfo holding an ML-DSA-65 key
 * (RFC 9881, OID 2.16.840.1.101.3.4.3.18). The raw key follows it.
 */
const ML_DSA_65_SPKI_PREFIX = Uint8Array.from([
    0x30, 0x82, 0x07, 0xb2, 0x30, 0x0b, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01,
    0x65, 0x03, 0x04, 0x03, 0x12, 0x03, 0x82, 0x07, 0xa1, 0x00,
])

/** Wraps a raw ML-DSA-65 public key in an X.509 SubjectPublicKeyInfo. */
export const mlDsa65PublicKeyToDer = (rawPublicKey: Uint8Array): Uint8Array => {
    if (rawPublicKey.length !== ML_DSA_65_PUBLIC_KEY_LENGTH) {
        throw new Error(
            `ML-DSA-65 public key must be ${ML_DSA_65_PUBLIC_KEY_LENGTH} bytes, got ${rawPublicKey.length}`
        )
    }
    const der = new Uint8Array(
        ML_DSA_65_SPKI_PREFIX.length + rawPublicKey.length
    )
    der.set(ML_DSA_65_SPKI_PREFIX, 0)
    der.set(rawPublicKey, ML_DSA_65_SPKI_PREFIX.length)
    return der
}

/** Extracts the raw ML-DSA-65 public key from its X.509 SubjectPublicKeyInfo. */
export const mlDsa65PublicKeyFromDer = (
    derPublicKey: Uint8Array
): Uint8Array => {
    const prefix = derPublicKey.subarray(0, ML_DSA_65_SPKI_PREFIX.length)
    if (
        derPublicKey.length !==
            ML_DSA_65_SPKI_PREFIX.length + ML_DSA_65_PUBLIC_KEY_LENGTH ||
        !prefix.every((byte, i) => byte === ML_DSA_65_SPKI_PREFIX[i])
    ) {
        throw new Error('Not a DER X.509 SubjectPublicKeyInfo ML-DSA-65 key')
    }
    return derPublicKey.slice(ML_DSA_65_SPKI_PREFIX.length)
}

interface MlDsa65Implementation {
    publicKeyFromSeed(seed: Uint8Array): Promise<Uint8Array>
    sign(message: Uint8Array, seed: Uint8Array): Promise<Uint8Array>
    verify(
        signature: Uint8Array,
        message: Uint8Array,
        rawPublicKey: Uint8Array
    ): Promise<boolean>
}

/**
 * The parts of SubtleCrypto used here. ML-DSA and the `raw-seed` / `raw-public`
 * formats are newer than the TypeScript DOM typings.
 */
interface MlDsaSubtleCrypto {
    generateKey(
        algorithm: { name: string },
        extractable: boolean,
        usages: string[]
    ): Promise<unknown>
    importKey(
        format: 'raw-seed' | 'raw-public',
        keyData: Uint8Array,
        algorithm: { name: string },
        extractable: boolean,
        usages: string[]
    ): Promise<unknown>
    exportKey(format: 'jwk', key: unknown): Promise<{ pub?: string }>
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

const ML_DSA_65 = { name: 'ML-DSA-65' }

const base64UrlToBytes = (value: string): Uint8Array =>
    naclUtil.decodeBase64(
        value.replace(/-/g, '+').replace(/_/g, '/') +
            '='.repeat((4 - (value.length % 4)) % 4)
    )

const webCryptoImplementation = (
    s: MlDsaSubtleCrypto
): MlDsa65Implementation => ({
    async publicKeyFromSeed(seed) {
        const key = await s.importKey('raw-seed', seed, ML_DSA_65, true, [
            'sign',
        ])
        const { pub } = await s.exportKey('jwk', key)
        if (!pub) throw new Error('WebCrypto did not export the public key')
        return base64UrlToBytes(pub)
    },
    async sign(message, seed) {
        const key = await s.importKey('raw-seed', seed, ML_DSA_65, false, [
            'sign',
        ])
        return new Uint8Array(await s.sign(ML_DSA_65, key, message))
    },
    async verify(signature, message, rawPublicKey) {
        const key = await s.importKey(
            'raw-public',
            rawPublicKey,
            ML_DSA_65,
            false,
            ['verify']
        )
        return s.verify(ML_DSA_65, key, signature, message)
    },
})

const jsImplementation = async (): Promise<MlDsa65Implementation> => {
    const { ml_dsa65 } = await import('@noble/post-quantum/ml-dsa.js')
    return {
        publicKeyFromSeed: async (seed) => ml_dsa65.keygen(seed).publicKey,
        sign: async (message, seed) =>
            ml_dsa65.sign(message, ml_dsa65.keygen(seed).secretKey),
        verify: async (signature, message, rawPublicKey) =>
            ml_dsa65.verify(signature, message, rawPublicKey),
    }
}

let webCrypto: Promise<MlDsaSubtleCrypto | undefined> | undefined

/** The platform's SubtleCrypto if it supports ML-DSA-65. Detected once, on first use. */
const detectWebCrypto = (): Promise<MlDsaSubtleCrypto | undefined> =>
    (webCrypto ??= (async () => {
        const s = globalThis.crypto?.subtle as unknown as
            | MlDsaSubtleCrypto
            | undefined
        if (!s) return undefined
        try {
            await s.generateKey(ML_DSA_65, false, ['sign', 'verify'])
            return s
        } catch {
            return undefined
        }
    })())

/** Whether the platform's WebCrypto API supports ML-DSA-65. The result is cached. */
export const isWebCryptoMlDsa65Supported = async (): Promise<boolean> =>
    (await detectWebCrypto()) !== undefined

const implementation = async (
    options?: MlDsaOptions
): Promise<MlDsa65Implementation> => {
    const s = await detectWebCrypto()
    if (s) {
        return webCryptoImplementation(s)
    }
    if (options?.fallback ?? true) {
        return jsImplementation()
    }
    throw new Error(
        'ML-DSA-65 is not supported by the WebCrypto API in this environment. The fallback was disabled with { fallback: false }.'
    )
}

const decodeSeed = (privateKey: string): Uint8Array => {
    const seed = naclUtil.decodeBase64(privateKey)
    if (seed.length !== ML_DSA_65_SEED_LENGTH) {
        throw new Error(
            `ML-DSA-65 private key must be a ${ML_DSA_65_SEED_LENGTH}-byte seed, got ${seed.length} bytes`
        )
    }
    return seed
}

/**
 * Creates an ML-DSA-65 key pair.
 * @param options.seed optional 32-byte seed for deterministic key generation
 * @returns base64 DER X.509 SubjectPublicKeyInfo public key, and base64 32-byte seed as the private key
 */
export const createMlDsa65KeyPair = async (
    options?: MlDsaOptions & { seed?: Uint8Array }
): Promise<KeyPair> => {
    const impl = await implementation(options)
    const seed =
        options?.seed ??
        globalThis.crypto.getRandomValues(new Uint8Array(ML_DSA_65_SEED_LENGTH))
    if (seed.length !== ML_DSA_65_SEED_LENGTH) {
        throw new Error(
            `ML-DSA-65 seed must be ${ML_DSA_65_SEED_LENGTH} bytes, got ${seed.length}`
        )
    }
    const rawPublicKey = await impl.publicKeyFromSeed(seed)
    return {
        publicKey: naclUtil.encodeBase64(mlDsa65PublicKeyToDer(rawPublicKey)),
        privateKey: naclUtil.encodeBase64(seed),
    }
}

/** Signs a base64 transaction hash with a base64 ML-DSA-65 seed (pure ML-DSA, empty context). */
export const signTransactionHashMlDsa65 = async (
    txHash: string,
    privateKey: string,
    options?: MlDsaOptions
): Promise<string> => {
    const impl = await implementation(options)
    const signature = await impl.sign(
        naclUtil.decodeBase64(txHash),
        decodeSeed(privateKey)
    )
    return naclUtil.encodeBase64(signature)
}

/** Verifies an ML-DSA-65 signature; the public key is base64 DER X.509 SubjectPublicKeyInfo. */
export const verifySignedTxHashMlDsa65 = async (
    txHash: string,
    publicKey: string,
    signature: string,
    options?: MlDsaOptions
): Promise<boolean> => {
    const impl = await implementation(options)
    return impl.verify(
        naclUtil.decodeBase64(signature),
        naclUtil.decodeBase64(txHash),
        mlDsa65PublicKeyFromDer(naclUtil.decodeBase64(publicKey))
    )
}
