// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    signTransactionHash,
    signTransactionHashMlDsa65,
    verifySignedTxHash,
    verifySignedTxHashMlDsa65,
} from '@canton-network/core-signing-lib'
import { base64ToBytes } from '@canton-network/core-types'
import { describe, it, expect } from 'vitest'

import { KeysNamespace } from './index.ts'

const messageToSign = 'EiAbC9+Qc4sRfwZLpRB7+ZtCgLHYiIhiENMoM6DsFhcFHQ=='

describe('Keys namespace', () => {
    it('should generate a valid keypair to sign transactions with', () => {
        const keys = new KeysNamespace()
        // disable for testing backwards compatibility
        // oxlint-disable-next-line typescript/no-deprecated
        const keyPair = keys.generate()

        const signature = signTransactionHash(messageToSign, keyPair.privateKey)
        const verify = verifySignedTxHash(
            messageToSign,
            keyPair.publicKey,
            signature
        )

        expect(verify).toBe(true)
    })

    it('should calculate the fingerprint correctly from a known base64 encoded public key', async () => {
        const keys = new KeysNamespace()
        const publicKeyWithKnownFingerprint =
            'PJCUPZmCN134OST9ofcs2BGLJ/4ju8BT/xiZjzSO6t4='

        const fingerprint = await keys.fingerprint(
            publicKeyWithKnownFingerprint
        )

        expect(fingerprint).toEqual(
            '1220def9be3ebfa2ff62e63e4ce8e05551f0487371447ac19178cfdb40da37b28059'
        )
    })

    it('should generate an ML-DSA-65 keypair to sign transactions with', async () => {
        const keys = new KeysNamespace()
        const keyPair = await keys.generate({ algorithm: 'ml-dsa-65' })

        const signature = await signTransactionHashMlDsa65(
            messageToSign,
            keyPair.privateKey
        )
        const verify = await verifySignedTxHashMlDsa65(
            messageToSign,
            keyPair.publicKey,
            signature
        )

        expect(verify).toBe(true)
    })

    it('should pass the fallback option through for ML-DSA-65 keypair', async () => {
        const keys = new KeysNamespace()
        const generated = keys.generate({
            algorithm: 'ml-dsa-65',
            fallback: false,
        })

        await generated.then(
            (keyPair) =>
                expect(base64ToBytes(keyPair.publicKey)).toHaveLength(1974),
            (error: Error) => expect(error.message).toMatch(/fallback/)
        )
    })

    it('should generate ed25519 keys by default', async () => {
        const keys = new KeysNamespace()

        // disable for testing backwards compatibility
        // oxlint-disable-next-line typescript/no-deprecated
        expect(base64ToBytes(keys.generate().publicKey)).toHaveLength(32)
        expect(
            base64ToBytes(
                (await keys.generate({ algorithm: 'ed25519' })).publicKey
            )
        ).toHaveLength(32)
    })
})
