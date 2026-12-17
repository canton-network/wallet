// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { base64ToBytes, bytesToBase64 } from '@canton-network/core-types'
import nacl from 'tweetnacl'

import {
    ed25519,
    toRaw,
    type KeyPair,
    type PrivateKey,
    type PublicKey,
} from './signing-scheme.ts'

// The functions below take Ed25519 keys in every format the signing scheme accepts, and
// sign and verify like signingScheme('ed25519'), but synchronously. They return raw
// keys rather than SPKI and PKCS#8.

const keyPairOf = (privateKey: PrivateKey) =>
    nacl.sign.keyPair.fromSeed(
        ed25519.seedFromPrivateKey(base64ToBytes(privateKey))
    )

/** Verifies an Ed25519 signature of a base64 transaction hash. */
export const verifySignedTxHash = (
    txHash: string,
    publicKey: PublicKey,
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

/** Signs a base64 transaction hash with an Ed25519 private key. */
export const signTransactionHash = (
    txHash: string,
    privateKey: PrivateKey
): string => {
    const message = base64ToBytes(txHash)
    return bytesToBase64(
        nacl.sign.detached(message, keyPairOf(privateKey).secretKey)
    )
}

/** Signs the UTF-8 encoding of a message with an Ed25519 private key. */
export const signMessage = (message: string, privateKey: PrivateKey): string =>
    bytesToBase64(
        nacl.sign.detached(
            new TextEncoder().encode(message),
            keyPairOf(privateKey).secretKey
        )
    )

/** Returns the raw public key of an Ed25519 private key. */
export const getPublicKeyFromPrivate = (privateKey: PrivateKey): PublicKey =>
    bytesToBase64(keyPairOf(privateKey).publicKey)

/** Creates a random raw Ed25519 key pair; the private key is the seed followed by the public key. */
export const createKeyPair = (): KeyPair => {
    const key = nacl.sign.keyPair()
    const publicKey = bytesToBase64(key.publicKey)
    const privateKey = bytesToBase64(key.secretKey)

    return { publicKey, privateKey }
}
