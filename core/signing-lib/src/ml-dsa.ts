// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js'
import naclUtil from 'tweetnacl-util'

import type { KeyPair } from './index.ts'

/** Raw ML-DSA-65 public key length in bytes (FIPS 204). */
export const ML_DSA_65_PUBLIC_KEY_LENGTH = 1952

/**
 * DER prefix of an X.509 SubjectPublicKeyInfo holding an ML-DSA-65 key
 * (RFC 9881, OID 2.16.840.1.101.3.4.3.18). The raw key follows it.
 */
const ML_DSA_65_SPKI_PREFIX = Uint8Array.from([
    0x30, 0x82, 0x07, 0xb2, 0x30, 0x0b, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01,
    0x65, 0x03, 0x04, 0x03, 0x12, 0x03, 0x82, 0x07, 0xa1, 0x00,
])

/**
 * Wraps a raw ML-DSA-65 public key in an X.509 SubjectPublicKeyInfo.
 * Canton only accepts ML-DSA keys in this format
 * (CRYPTO_KEY_FORMAT_DER_X509_SUBJECT_PUBLIC_KEY_INFO), and fingerprints these bytes.
 */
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

/**
 * Creates an ML-DSA-65 key pair.
 * @param seed optional 32-byte seed for deterministic key generation
 * @returns base64 public key as DER X.509 SubjectPublicKeyInfo, and base64 secret key (4032 bytes)
 */
export const createMlDsa65KeyPair = (seed?: Uint8Array): KeyPair => {
    const { publicKey, secretKey } = ml_dsa65.keygen(seed)
    return {
        publicKey: naclUtil.encodeBase64(mlDsa65PublicKeyToDer(publicKey)),
        privateKey: naclUtil.encodeBase64(secretKey),
    }
}

/** Signs a base64 transaction hash with a base64 ML-DSA-65 secret key (pure ML-DSA, empty context). */
export const signTransactionHashMlDsa65 = (
    txHash: string,
    privateKey: string
): string =>
    naclUtil.encodeBase64(
        ml_dsa65.sign(
            naclUtil.decodeBase64(txHash),
            naclUtil.decodeBase64(privateKey)
        )
    )

/** Verifies an ML-DSA-65 signature; the public key is base64 DER X.509 SubjectPublicKeyInfo. */
export const verifySignedTxHashMlDsa65 = (
    txHash: string,
    publicKey: string,
    signature: string
): boolean =>
    ml_dsa65.verify(
        naclUtil.decodeBase64(signature),
        naclUtil.decodeBase64(txHash),
        mlDsa65PublicKeyFromDer(naclUtil.decodeBase64(publicKey))
    )
