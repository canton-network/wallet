// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    createPrivateKey,
    createPublicKey,
    generateKeyPairSync,
    sign,
    verify,
} from 'node:crypto'

import { base64ToBytes, bytesToBase64 } from '@canton-network/core-types'
import { describe, expect, it } from 'vitest'

import { signingScheme, type LocalSigningAlgorithm } from './signing-scheme.ts'

const TX_HASH = 'iL6weD45T2EoaZutQpBjdKtkGX0mDbBbsM/utRi6OsI='

const der = (base64: string) => Buffer.from(base64ToBytes(base64))

// Node's OpenSSL checks the key and signature formats, and the signatures
describe.each<[LocalSigningAlgorithm, string, string]>([
    ['ecdsa-p256', 'prime256v1', 'sha256'],
    ['ecdsa-p384', 'secp384r1', 'sha384'],
])('%s', (algorithm, namedCurve, hash) => {
    const scheme = signingScheme(algorithm)

    it('creates keys and signatures Node accepts', async () => {
        const { publicKey, privateKey } = await scheme.createKeyPair()
        const signature = await scheme.signTransactionHash(TX_HASH, privateKey)
        const nodePublicKey = createPublicKey({
            key: der(publicKey),
            format: 'der',
            type: 'spki',
        })

        expect(nodePublicKey.asymmetricKeyDetails?.namedCurve).toBe(namedCurve)
        expect(
            bytesToBase64(
                createPublicKey(
                    createPrivateKey({
                        key: der(privateKey),
                        format: 'der',
                        type: 'pkcs8',
                    })
                ).export({ format: 'der', type: 'spki' })
            )
        ).toBe(publicKey)
        expect(
            verify(
                hash,
                der(TX_HASH),
                { key: nodePublicKey, dsaEncoding: 'der' },
                der(signature)
            )
        ).toBe(true)
    })

    it("accepts Node's keys and signatures", async () => {
        const keyPair = generateKeyPairSync('ec', { namedCurve })
        const privateKey = bytesToBase64(
            keyPair.privateKey.export({ format: 'der', type: 'pkcs8' })
        )
        const publicKey = bytesToBase64(
            keyPair.publicKey.export({ format: 'der', type: 'spki' })
        )
        const signature = bytesToBase64(
            sign(hash, der(TX_HASH), {
                key: keyPair.privateKey,
                dsaEncoding: 'der',
            })
        )

        expect(await scheme.getPublicKeyFromPrivate(privateKey)).toBe(publicKey)
        expect(
            await scheme.verifySignedTxHash(TX_HASH, publicKey, signature)
        ).toBe(true)
    })
})
