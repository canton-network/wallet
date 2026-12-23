// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

export {
    createKeyPair,
    getPublicKeyFromPrivate,
    signMessage,
    signTransactionHash,
    verifySignedTxHash,
} from './ed25519-sync.ts'
export {
    ed25519RawPublicKey,
    fingerprint,
    publicKeysEqual,
    isLocalSigningAlgorithm,
    signingAlgorithmOf,
    signingScheme,
    toPkcs8PrivateKey,
    toSpkiPublicKey,
    type KeyPair,
    type LocalSigningAlgorithm,
    type PrivateKey,
    type PublicKey,
    type SigningAlgorithm,
    type SigningScheme,
} from './signing-scheme.ts'
export {
    cantonSigningSpecs,
    type SignatureFormat,
    type SigningAlgorithmSpec,
    type SigningKeySpec,
} from './canton-signing-specs.ts'
