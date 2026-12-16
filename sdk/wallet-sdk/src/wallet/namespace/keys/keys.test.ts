// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    signingScheme,
    signTransactionHash,
    verifySignedTxHash,
    type LocalSigningAlgorithm,
} from '@canton-network/core-signing-scheme'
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
        const scheme = signingScheme('ml-dsa-65')

        const signature = await scheme.signTransactionHash(
            messageToSign,
            keyPair.privateKey
        )
        const verify = await scheme.verifySignedTxHash(
            messageToSign,
            keyPair.publicKey,
            signature
        )

        expect(verify).toBe(true)
    })

    it('should generate ML-DSA-65 keys in the format Canton accepts', async () => {
        const keys = new KeysNamespace()
        const keyPair = await keys.generate({ algorithm: 'ml-dsa-65' })

        expect(base64ToBytes(keyPair.publicKey)).toHaveLength(1974)
        expect(base64ToBytes(keyPair.privateKey)).toHaveLength(54)
    })

    it('should generate ECDSA P-256 keys in the format Canton accepts', async () => {
        const keys = new KeysNamespace()
        const keyPair = await keys.generate({ algorithm: 'ecdsa-p256' })
        const scheme = signingScheme('ecdsa-p256')
        const signature = await scheme.signTransactionHash(
            messageToSign,
            keyPair.privateKey
        )

        expect(base64ToBytes(keyPair.publicKey)).toHaveLength(91)
        expect(
            await scheme.verifySignedTxHash(
                messageToSign,
                keyPair.publicKey,
                signature
            )
        ).toBe(true)
    })

    it('should generate Ed25519 keys that the synchronous signing API accepts', async () => {
        const keys = new KeysNamespace()
        const keyPair = await keys.generate({ algorithm: 'ed25519' })

        expect(base64ToBytes(keyPair.publicKey)).toHaveLength(44)
        expect(base64ToBytes(keyPair.privateKey)).toHaveLength(48)
        expect(
            verifySignedTxHash(
                messageToSign,
                keyPair.publicKey,
                signTransactionHash(messageToSign, keyPair.privateKey)
            )
        ).toBe(true)
    })

    it('should reject an unsupported algorithm', async () => {
        const keys = new KeysNamespace()

        await expect(
            keys.generate({
                algorithm: 'rsa' as unknown as LocalSigningAlgorithm,
            })
        ).rejects.toThrow('Unsupported signing algorithm: rsa')
    })
})
