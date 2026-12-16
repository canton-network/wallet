// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    createPrivateKey,
    createPublicKey,
    generateKeyPairSync,
    type KeyObject,
} from 'node:crypto'

import { base64ToBytes, bytesToBase64 } from '@canton-network/core-types'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { signingScheme, type LocalSigningAlgorithm } from './signing-scheme.ts'

afterEach(() => vi.unstubAllGlobals())

const IMPLEMENTATIONS = [
    ['WebCrypto', () => {}],
    [
        'pure-JS fallback',
        () => vi.stubGlobal('SubtleCrypto', { supports: () => false }),
    ],
] as const

/** Node's public key of a PKCS#8 private key, as base64 SPKI. */
const nodePublicKeyOf = (privateKey: string) =>
    bytesToBase64(
        createPublicKey(
            createPrivateKey({
                key: Buffer.from(base64ToBytes(privateKey)),
                format: 'der',
                type: 'pkcs8',
            })
        ).export({ format: 'der', type: 'spki' })
    )

// Node's own DER parser checks the key formats
describe.each<[LocalSigningAlgorithm, 'ed25519' | 'ml-dsa-65']>([
    ['ed25519', 'ed25519'],
    ['ml-dsa-65', 'ml-dsa-65'],
])('%s', (algorithm, nodeKeyType) => {
    describe.each(IMPLEMENTATIONS)('%s', (_name, setUp) => {
        it('derives a public key Node parses as SPKI', async () => {
            setUp()
            const { publicKey } = await signingScheme(algorithm).createKeyPair()

            expect(
                createPublicKey({
                    key: Buffer.from(base64ToBytes(publicKey)),
                    format: 'der',
                    type: 'spki',
                }).asymmetricKeyType
            ).toBe(nodeKeyType)
        })

        it('creates a private key Node parses as PKCS#8 of the same key pair', async () => {
            setUp()
            const { publicKey, privateKey } =
                await signingScheme(algorithm).createKeyPair()

            expect(nodePublicKeyOf(privateKey)).toBe(publicKey)
        })

        it("accepts Node's PKCS#8 private keys", async () => {
            setUp()
            // @types/node has no overload for ML-DSA key types yet
            const keyPair = (
                generateKeyPairSync as (type: string) => {
                    publicKey: KeyObject
                    privateKey: KeyObject
                }
            )(nodeKeyType)
            const privateKey = bytesToBase64(
                keyPair.privateKey.export({ format: 'der', type: 'pkcs8' })
            )

            expect(
                await signingScheme(algorithm).getPublicKeyFromPrivate(
                    privateKey
                )
            ).toBe(
                bytesToBase64(
                    keyPair.publicKey.export({ format: 'der', type: 'spki' })
                )
            )
        })
    })
})
