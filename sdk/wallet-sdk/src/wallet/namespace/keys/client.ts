// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    createKeyPair,
    createMlDsa65KeyPair,
    type KeyPair,
    type MlDsaOptions,
    type PublicKey,
    type SigningAlgorithm,
} from '@canton-network/core-signing-lib'

import { base64ToBytes, bytesToHex } from '../utils/encoding.ts'

export class KeysNamespace {
    /**
     * Generates a key pair asynchronously using the specified signing algorithm.
     *
     * @param options.algorithm `ed25519` (default) or `ml-dsa-65` (post-quantum).
     * For `ml-dsa-65` the public key is DER X.509 SubjectPublicKeyInfo, which is the format
     * Canton accepts for ML-DSA keys and the bytes it fingerprints.
     * @returns A Promise resolving to a base64-encoded public/private key pair.
     */
    public generate(
        options?: { algorithm?: SigningAlgorithm } & MlDsaOptions
    ): Promise<KeyPair>

    /**
     * Generates an Ed25519 key pair synchrously
     * @deprecated Use `await generate({algorithm: 'ed25519})` instead
     * This form only supports Ed25519 and will be removed in a future release
     * @returns A base encoded public/private keypair
     */
    public generate(): KeyPair

    public generate(
        options?: { algorithm?: SigningAlgorithm } & MlDsaOptions
    ): KeyPair | Promise<KeyPair> {
        if (options === undefined) {
            return createKeyPair()
        }
        switch (options?.algorithm ?? 'ed25519') {
            case 'ed25519':
                return Promise.resolve(createKeyPair())
            case 'ml-dsa-65':
                return createMlDsa65KeyPair()
        }
    }

    /**
     *
     * @param publicKey base64 encoded public key
     * @returns hex encoded fingerprint
     */
    public async fingerprint(publicKey: PublicKey) {
        const hashPurpose = 12 // For `PublicKeyFingerprint`
        const keyBytes = base64ToBytes(publicKey)
        const hashInput = new Uint8Array(4 + keyBytes.length)
        hashInput[0] = (hashPurpose >>> 24) & 0xff
        hashInput[1] = (hashPurpose >>> 16) & 0xff
        hashInput[2] = (hashPurpose >>> 8) & 0xff
        hashInput[3] = hashPurpose & 0xff
        hashInput.set(keyBytes, 4)

        const hash = new Uint8Array(
            await crypto.subtle.digest('SHA-256', hashInput)
        )
        const multiprefix = new Uint8Array([0x12, 0x20])
        const result = new Uint8Array(multiprefix.length + hash.length)
        result.set(multiprefix, 0)
        result.set(hash, multiprefix.length)
        return bytesToHex(result)
    }
}
