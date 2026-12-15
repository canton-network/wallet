// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    createKeyPair,
    fingerprint,
    type KeyPair,
    type PublicKey,
} from '@canton-network/core-signing-scheme'

export class KeysNamespace {
    /**
     *
     * @returns A base64 encoded public/private key pair
     */
    public generate(): KeyPair {
        return createKeyPair()
    }

    /**
     *
     * @param publicKey base64 encoded public key
     * @returns hex encoded fingerprint
     */
    public async fingerprint(publicKey: PublicKey) {
        return fingerprint(publicKey)
    }
}
