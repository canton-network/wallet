// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    createKeyPair,
    fingerprint,
    signingScheme,
    type KeyPair,
    type PublicKey,
    type SigningAlgorithm,
} from '@canton-network/core-signing-scheme'

export class KeysNamespace {
    /**
     * Generates a key pair asynchronously using the specified signing algorithm.
     *
     * @param options.algorithm `ed25519` or `ml-dsa-65`, signing algorithm for key pair.
     * @returns A Promise resolving to a base64-encoded key pair: a DER X.509
     *   SubjectPublicKeyInfo (SPKI) public key and a DER PKCS#8 private key,
     *   the formats Canton uses for keys.
     */
    public generate(options: { algorithm: SigningAlgorithm }): Promise<KeyPair>
    /**
     * Generates an Ed25519 key pair synchronously.
     *
     * @deprecated Use `await generate({ algorithm: 'ed25519' })` instead.
     * This form only supports Ed25519 and will be removed in a future release.
     * @returns A base64-encoded public/private key pair.
     */
    public generate(): KeyPair

    public generate(options?: {
        algorithm: SigningAlgorithm
    }): KeyPair | Promise<KeyPair> {
        if (options === undefined) {
            return createKeyPair()
        }
        switch (options.algorithm) {
            case 'ed25519':
                return signingScheme('ed25519').createKeyPair()
            case 'ml-dsa-65':
                return signingScheme('ml-dsa-65').createKeyPair()
            default: {
                const unsupported: never = options.algorithm
                return Promise.reject(
                    new Error(
                        `Unsupported signing algorithm: ${String(unsupported)}`
                    )
                )
            }
        }
    }

    /**
     * Computes Canton's fingerprint of a public key.
     *
     * Canton hashes the key in a format that depends on the algorithm, which this
     * method handles:
     * - **Ed25519**: the raw 32-byte key is hashed. A DER X.509
     *   SubjectPublicKeyInfo (SPKI) key, as created by
     *   `generate({ algorithm: 'ed25519' })`, is unwrapped to the raw key first, so
     *   both formats give the same fingerprint, which is the one Canton computes.
     * - **ML-DSA-65**: the DER X.509 SPKI key is hashed as given, as created by
     *   `generate({ algorithm: 'ml-dsa-65' })`.
     *
     *
     * @param publicKey base64-encoded public key, as returned by `generate()`.
     *   Ed25519 keys may be raw or SPKI. ML-DSA-65 keys must be SPKI.
     * @returns hex-encoded fingerprint, for example `1220…` for SHA-256
     */
    public async fingerprint(publicKey: PublicKey) {
        return fingerprint(publicKey)
    }
}
