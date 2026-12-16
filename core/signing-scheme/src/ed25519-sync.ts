// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { base64ToBytes, bytesToBase64 } from '@canton-network/core-types'
import nacl from 'tweetnacl'

import { ed25519, toRaw, type KeyPair } from './signing-scheme.ts'

// The functions below accept Ed25519 keys in every format the signing scheme does, and
// behave like signingScheme('ed25519'), but synchronously.

/** Key pair of an Ed25519 private key in any format the signing scheme accepts. */
const keyPairOf = (privateKey: string) =>
    nacl.sign.keyPair.fromSeed(
        ed25519.seedFromPrivateKey(base64ToBytes(privateKey))
    )

/** Verifies an Ed25519 signature; the public key may be raw or SPKI. */
export const verifySignedTxHash = (
    txHash: string,
    publicKey: string,
    signature: string
): boolean => {
    const rawPublicKey = toRaw(ed25519, base64ToBytes(publicKey))
    const signatureBytes = base64ToBytes(signature)
    return (
        signatureBytes.length === nacl.sign.signatureLength &&
        nacl.sign.detached.verify(
            base64ToBytes(txHash),
            signatureBytes,
            rawPublicKey
        )
    )
}

/** Signs a base64 transaction hash with an Ed25519 private key in any format the signing scheme accepts. */
export const signTransactionHash = (
    txHash: string,
    privateKey: string
): string => {
    const message = base64ToBytes(txHash)
    return bytesToBase64(
        nacl.sign.detached(message, keyPairOf(privateKey).secretKey)
    )
}

/** Signs the UTF-8 encoding of a message with an Ed25519 private key in any format the signing scheme accepts. */
export const signMessage = (message: string, privateKey: string): string =>
    bytesToBase64(
        nacl.sign.detached(
            new TextEncoder().encode(message),
            keyPairOf(privateKey).secretKey
        )
    )

/** Returns the raw public key of an Ed25519 private key in any format the signing scheme accepts. */
export const getPublicKeyFromPrivate = (privateKeyBase64: string): string =>
    bytesToBase64(keyPairOf(privateKeyBase64).publicKey)

export const createKeyPair = (): KeyPair => {
    const key = nacl.sign.keyPair()
    const publicKey = bytesToBase64(key.publicKey)
    const privateKey = bytesToBase64(key.secretKey)

    return { publicKey, privateKey }
}
