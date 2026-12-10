// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { base64ToBytes, bytesToBase64 } from '@canton-network/core-types'
import nacl from 'tweetnacl'

import { SigningProvider } from './config/schema.ts'
import type { Methods } from './rpc-gen/index.ts'
import type { Error as RpcError } from './rpc-gen/typings.ts'
import { ed25519, toRaw } from './signing-scheme.ts'

// Re-export SigningProvider from config schema
export { SigningProvider }

export { default as buildController, type Methods } from './rpc-gen/index.ts'
export type * from './rpc-gen/typings.ts'
export type * from './SigningDriverStore.ts'
export * from './config/schema.ts'
export {
    fingerprint,
    publicKeysEqual,
    signingAlgorithmOf,
    signingScheme,
    toRawPublicKey,
    toSpkiPublicKey,
    type SigningAlgorithm,
    type SigningScheme,
} from './signing-scheme.ts'

export const CC_COIN_TYPE = 6767

export function isRpcError<T>(value: T | RpcError): value is RpcError {
    return (value as RpcError).error_description !== undefined
}

export enum PartyMode {
    INTERNAL = 'internal',
    EXTERNAL = 'external',
}

export type PublicKey = string
export type PrivateKey = string

export interface KeyPair {
    publicKey: PublicKey
    privateKey: PrivateKey
}

export interface IdentityClaims {
    sub?: string
    email?: string
}

export type ClaimName = keyof IdentityClaims
export type ClaimsFor<C extends ClaimName> = Pick<Required<IdentityClaims>, C>

export interface SigningDriverInterface<C extends ClaimName = ClaimName> {
    partyMode: PartyMode
    signingProvider: SigningProvider
    /** Name of the provider to show to people, instead of its configuration id */
    label: string
    requiredClaims: ReadonlyArray<C>
    controller: (claims: ClaimsFor<C>) => Methods
}

// The functions below accept Ed25519 keys in every format the signing scheme does, and
// behave like signingScheme('ed25519'), but synchronously.

/** Key pair of a 32-byte seed or a 64-byte private key. */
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

/** Signs a base64 transaction hash with an Ed25519 seed or 64-byte private key. */
export const signTransactionHash = (
    txHash: string,
    privateKey: string
): string => {
    const message = base64ToBytes(txHash)
    return bytesToBase64(
        nacl.sign.detached(message, keyPairOf(privateKey).secretKey)
    )
}

/** Signs the UTF-8 encoding of a message with an Ed25519 seed or 64-byte private key. */
export const signMessage = (message: string, privateKey: string): string =>
    bytesToBase64(
        nacl.sign.detached(
            new TextEncoder().encode(message),
            keyPairOf(privateKey).secretKey
        )
    )

/** Returns the raw public key of an Ed25519 seed or 64-byte private key. */
export const getPublicKeyFromPrivate = (privateKeyBase64: string): string =>
    bytesToBase64(keyPairOf(privateKeyBase64).publicKey)

export const createKeyPair = (): KeyPair => {
    const key = nacl.sign.keyPair()
    const publicKey = bytesToBase64(key.publicKey)
    const privateKey = bytesToBase64(key.secretKey)

    return { publicKey, privateKey }
}
