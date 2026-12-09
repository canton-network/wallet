// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { base64ToBytes, bytesToBase64 } from '@canton-network/core-types'

import type { KeyPair } from './index.ts'

export type MlDsaOptions = {
    /**
     * Whether to fallback to the `@noble/post-quantum` implementation when the
     * platform's WebCrypto API does not support the algorithm. Defaults to true; when
     * false, the call throws instead.
     */
    fallback?: boolean
}

/** Parameters of an ML-DSA parameter set (FIPS 204). */
interface MlDsaParameters {
    /** WebCrypto algorithm name. */
    readonly name: 'ML-DSA-44' | 'ML-DSA-65' | 'ML-DSA-87'
    /** The matching export of `@noble/post-quantum/ml-dsa.js`. */
    readonly noble: 'ml_dsa44' | 'ml_dsa65' | 'ml_dsa87'
    /** Raw public key length in bytes. */
    readonly publicKeyLength: number
    /**
     * DER prefix of an X.509 SubjectPublicKeyInfo holding the key (RFC 9881); the raw
     * key follows it.
     */
    readonly spkiPrefix: Uint8Array
}

const ML_DSA_65: MlDsaParameters = {
    name: 'ML-DSA-65',
    noble: 'ml_dsa65',
    publicKeyLength: 1952,
    spkiPrefix: Uint8Array.from([
        0x30, 0x82, 0x07, 0xb2, 0x30, 0x0b, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01,
        0x65, 0x03, 0x04, 0x03, 0x12, 0x03, 0x82, 0x07, 0xa1, 0x00,
    ]),
}

/** Raw ML-DSA-65 public key length in bytes (FIPS 204). */
export const ML_DSA_65_PUBLIC_KEY_LENGTH = ML_DSA_65.publicKeyLength
/** ML-DSA seed (private key) length in bytes, the same for every parameter set. */
export const ML_DSA_65_SEED_LENGTH = 32

const publicKeyToDer = (
    params: MlDsaParameters,
    rawPublicKey: Uint8Array
): Uint8Array => {
    if (rawPublicKey.length !== params.publicKeyLength) {
        throw new Error(
            `${params.name} public key must be ${params.publicKeyLength} bytes, got ${rawPublicKey.length}`
        )
    }
    const der = new Uint8Array(params.spkiPrefix.length + rawPublicKey.length)
    der.set(params.spkiPrefix, 0)
    der.set(rawPublicKey, params.spkiPrefix.length)
    return der
}

const publicKeyFromDer = (
    params: MlDsaParameters,
    derPublicKey: Uint8Array
): Uint8Array => {
    const { spkiPrefix } = params
    if (
        derPublicKey.length !== spkiPrefix.length + params.publicKeyLength ||
        !spkiPrefix.every((byte, i) => byte === derPublicKey[i])
    ) {
        throw new Error(
            `Not a DER X.509 SubjectPublicKeyInfo ${params.name} key`
        )
    }
    return derPublicKey.slice(spkiPrefix.length)
}

/** Wraps a raw ML-DSA-65 public key in an X.509 SubjectPublicKeyInfo. */
export const mlDsa65PublicKeyToDer = (rawPublicKey: Uint8Array): Uint8Array =>
    publicKeyToDer(ML_DSA_65, rawPublicKey)

/** Extracts the raw ML-DSA-65 public key from its X.509 SubjectPublicKeyInfo. */
export const mlDsa65PublicKeyFromDer = (derPublicKey: Uint8Array): Uint8Array =>
    publicKeyFromDer(ML_DSA_65, derPublicKey)

/**
 * A signature scheme whose private key is a seed and whose public key is a DER X.509
 * SubjectPublicKeyInfo. Implemented with WebCrypto and with `@noble/post-quantum`.
 */
interface SignatureScheme {
    publicKeyFromSeed(seed: Uint8Array): Promise<Uint8Array>
    sign(message: Uint8Array, seed: Uint8Array): Promise<Uint8Array>
    verify(
        signature: Uint8Array,
        message: Uint8Array,
        derPublicKey: Uint8Array
    ): Promise<boolean>
}

interface PostQuantumSubtleCrypto {
    importKey(
        format: 'raw-seed' | 'spki',
        keyData: Uint8Array,
        algorithm: { name: string },
        extractable: boolean,
        usages: string[]
    ): Promise<unknown>
    getPublicKey(key: unknown, usages: string[]): Promise<unknown>
    exportKey(format: 'spki', key: unknown): Promise<ArrayBuffer>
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

const WEBCRYPTO_OPERATIONS = [
    'importKey',
    'getPublicKey',
    'exportKey',
    'sign',
    'verify',
] as const

type SubtleCryptoSupports = (operation: string, algorithm: string) => boolean

/**
 * Whether the platform's WebCrypto API supports every operation used here for the
 * algorithm, detected with `SubtleCrypto.supports`. See
 * https://developer.chrome.com/docs/modern-web-guidance/guides/security/digital-signatures#fallback_strategies
 */
const isWebCryptoSupported = (params: MlDsaParameters): boolean => {
    const subtleCrypto = (
        globalThis as { SubtleCrypto?: { supports?: SubtleCryptoSupports } }
    ).SubtleCrypto
    return (
        globalThis.crypto?.subtle !== undefined &&
        typeof subtleCrypto?.supports === 'function' &&
        WEBCRYPTO_OPERATIONS.every((operation) =>
            subtleCrypto.supports?.(operation, params.name)
        )
    )
}

export const isWebCryptoMlDsa65Supported = (): boolean =>
    isWebCryptoSupported(ML_DSA_65)

const webCryptoScheme = (params: MlDsaParameters): SignatureScheme => {
    const subtle = globalThis.crypto
        .subtle as unknown as PostQuantumSubtleCrypto
    const algorithm = { name: params.name }
    const importSeed = (seed: Uint8Array) =>
        subtle.importKey('raw-seed', seed, algorithm, false, ['sign'])
    return {
        async publicKeyFromSeed(seed) {
            const publicKey = await subtle.getPublicKey(
                await importSeed(seed),
                ['verify']
            )
            return new Uint8Array(await subtle.exportKey('spki', publicKey))
        },
        async sign(message, seed) {
            return new Uint8Array(
                await subtle.sign(algorithm, await importSeed(seed), message)
            )
        },
        async verify(signature, message, derPublicKey) {
            const publicKey = await subtle.importKey(
                'spki',
                derPublicKey,
                algorithm,
                false,
                ['verify']
            )
            return subtle.verify(algorithm, publicKey, signature, message)
        },
    }
}

const nobleScheme = async (
    params: MlDsaParameters
): Promise<SignatureScheme> => {
    const mlDsa = (await import('@noble/post-quantum/ml-dsa.js'))[params.noble]
    return {
        publicKeyFromSeed: async (seed) =>
            publicKeyToDer(params, mlDsa.keygen(seed).publicKey),
        sign: async (message, seed) =>
            mlDsa.sign(message, mlDsa.keygen(seed).secretKey),
        verify: async (signature, message, derPublicKey) =>
            mlDsa.verify(
                signature,
                message,
                publicKeyFromDer(params, derPublicKey)
            ),
    }
}

const signatureScheme = async (
    params: MlDsaParameters,
    options?: MlDsaOptions
): Promise<SignatureScheme> => {
    if (isWebCryptoSupported(params)) {
        return webCryptoScheme(params)
    }
    if (options?.fallback ?? true) {
        return nobleScheme(params)
    }
    throw new Error(
        `${params.name} is not supported by the WebCrypto API in this environment. The fallback was disabled with { fallback: false }.`
    )
}

const decodeSeed = (privateKey: string): Uint8Array => {
    const seed = base64ToBytes(privateKey)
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
    const scheme = await signatureScheme(ML_DSA_65, options)
    const seed =
        options?.seed ??
        globalThis.crypto.getRandomValues(new Uint8Array(ML_DSA_65_SEED_LENGTH))
    if (seed.length !== ML_DSA_65_SEED_LENGTH) {
        throw new Error(
            `ML-DSA-65 seed must be ${ML_DSA_65_SEED_LENGTH} bytes, got ${seed.length}`
        )
    }
    return {
        publicKey: bytesToBase64(await scheme.publicKeyFromSeed(seed)),
        privateKey: bytesToBase64(seed),
    }
}

/** Signs a base64 transaction hash with a base64 ML-DSA-65 seed (pure ML-DSA, empty context). */
export const signTransactionHashMlDsa65 = async (
    txHash: string,
    privateKey: string,
    options?: MlDsaOptions
): Promise<string> => {
    const scheme = await signatureScheme(ML_DSA_65, options)
    const signature = await scheme.sign(
        base64ToBytes(txHash),
        decodeSeed(privateKey)
    )
    return bytesToBase64(signature)
}

/** Verifies an ML-DSA-65 signature; the public key is base64 DER X.509 SubjectPublicKeyInfo. */
export const verifySignedTxHashMlDsa65 = async (
    txHash: string,
    publicKey: string,
    signature: string,
    options?: MlDsaOptions
): Promise<boolean> => {
    const derPublicKey = base64ToBytes(publicKey)
    publicKeyFromDer(ML_DSA_65, derPublicKey)
    const scheme = await signatureScheme(ML_DSA_65, options)
    return scheme.verify(
        base64ToBytes(signature),
        base64ToBytes(txHash),
        derPublicKey
    )
}
