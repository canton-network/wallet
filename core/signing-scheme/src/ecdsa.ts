// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { base64ToBytes, bytesToBase64 } from '@canton-network/core-types'

import type { PrivateKey, SigningScheme } from './signing-scheme.ts'

/** An ECDSA curve and the hash Canton signs with on it. */
export interface EcdsaCurve {
    /** WebCrypto name of the curve. */
    readonly namedCurve: 'P-256' | 'P-384'
    /** Hash of the message, as in Canton's `EC_DSA_SHA_256` and `EC_DSA_SHA_384`. */
    readonly hash: 'SHA-256' | 'SHA-384'
    /** Byte length of the integers r and s of a signature. */
    readonly size: number
}

/** DER INTEGER of an unsigned big-endian integer. */
const derInteger = (value: Uint8Array): number[] => {
    let start = 0
    while (start < value.length - 1 && value[start] === 0) start++
    const bytes = [...value.subarray(start)]
    if ((bytes[0] ?? 0) & 0x80) bytes.unshift(0)
    return [0x02, bytes.length, ...bytes]
}

/**
 * Returns the DER form of an ECDSA signature WebCrypto gives as r || s (IEEE
 * P1363), as Canton's `SIGNATURE_FORMAT_DER` expects. Short-form lengths
 * suffice: a P-384 signature is at most 104 bytes.
 */
export const toDerSignature = (signature: Uint8Array): Uint8Array => {
    const half = signature.length / 2
    const integers = [
        ...derInteger(signature.subarray(0, half)),
        ...derInteger(signature.subarray(half)),
    ]
    return Uint8Array.from([0x30, integers.length, ...integers])
}

/**
 * Returns the r || s form of a DER ECDSA signature whose integers have at most
 * `size` bytes, or undefined for anything else.
 */
export const fromDerSignature = (
    signature: Uint8Array,
    size: number
): Uint8Array<ArrayBuffer> | undefined => {
    if (signature[0] !== 0x30 || signature[1] !== signature.length - 2) {
        return undefined
    }
    const result = new Uint8Array(2 * size)
    let offset = 2
    for (const end of [size, 2 * size]) {
        const length = signature[offset + 1] ?? 0
        let value = signature.subarray(offset + 2, offset + 2 + length)
        if (
            signature[offset] !== 0x02 ||
            length === 0 ||
            value.length !== length
        ) {
            return undefined
        }
        if (value[0] === 0 && value.length > 1) value = value.subarray(1)
        if (value.length > size) return undefined
        result.set(value, end - value.length)
        offset += 2 + length
    }
    return offset === signature.length ? result : undefined
}

/**
 * The signing scheme of ECDSA on a curve, with WebCrypto, which every browser
 * and Node support for the NIST curves. Private keys are PKCS#8 and public keys
 * SPKI, as WebCrypto exports them; signatures are DER.
 */
export const ecdsaScheme = ({
    namedCurve,
    hash,
    size,
}: EcdsaCurve): SigningScheme => {
    const subtle = () => globalThis.crypto.subtle
    const keyParams = { name: 'ECDSA', namedCurve }
    const signParams = { name: 'ECDSA', hash }
    const exportBase64 = async (format: 'spki' | 'pkcs8', key: CryptoKey) =>
        bytesToBase64(new Uint8Array(await subtle().exportKey(format, key)))
    const importPrivateKey = async (
        privateKey: PrivateKey,
        extractable: boolean
    ) =>
        subtle().importKey(
            'pkcs8',
            Uint8Array.from(base64ToBytes(privateKey)),
            keyParams,
            extractable,
            ['sign']
        )
    const sign = async (message: Uint8Array, privateKey: PrivateKey) => {
        const signature = await subtle().sign(
            signParams,
            await importPrivateKey(privateKey, false),
            Uint8Array.from(message)
        )
        return bytesToBase64(toDerSignature(new Uint8Array(signature)))
    }
    return {
        async createKeyPair() {
            const { publicKey, privateKey } = await subtle().generateKey(
                keyParams,
                true,
                ['sign', 'verify']
            )
            return {
                publicKey: await exportBase64('spki', publicKey),
                privateKey: await exportBase64('pkcs8', privateKey),
            }
        },
        async getPublicKeyFromPrivate(privateKey) {
            const { x, y } = await subtle().exportKey(
                'jwk',
                await importPrivateKey(privateKey, true)
            )
            if (x === undefined || y === undefined) {
                throw new Error(`${namedCurve} private key has no public key`)
            }
            const publicKey = await subtle().importKey(
                'jwk',
                { kty: 'EC', crv: namedCurve, x, y },
                keyParams,
                true,
                ['verify']
            )
            return exportBase64('spki', publicKey)
        },
        signTransactionHash: async (txHash, privateKey) =>
            sign(base64ToBytes(txHash), privateKey),
        signMessage: async (message, privateKey) =>
            sign(new TextEncoder().encode(message), privateKey),
        async verifySignedTxHash(txHash, publicKey, signature) {
            const key = await subtle().importKey(
                'spki',
                Uint8Array.from(base64ToBytes(publicKey)),
                keyParams,
                false,
                ['verify']
            )
            const rawSignature = fromDerSignature(
                base64ToBytes(signature),
                size
            )
            return (
                rawSignature !== undefined &&
                subtle().verify(
                    signParams,
                    key,
                    rawSignature,
                    Uint8Array.from(base64ToBytes(txHash))
                )
            )
        },
    }
}
