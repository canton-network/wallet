// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { createPublicKey } from 'node:crypto'

import { base64ToBytes, bytesToBase64 } from '@canton-network/core-types'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { signingScheme, type SigningAlgorithm } from './signing-scheme.ts'

afterEach(() => vi.unstubAllGlobals())

// Node's own DER parser checks that the public keys are SubjectPublicKeyInfo
describe.each<[SigningAlgorithm, string]>([
    ['ed25519', 'ed25519'],
    ['ml-dsa-65', 'ml-dsa-65'],
])('%s', (algorithm, nodeKeyType) => {
    it.each([
        ['WebCrypto', () => {}],
        [
            'pure-JS fallback',
            () => vi.stubGlobal('SubtleCrypto', { supports: () => false }),
        ],
    ] as const)(
        'derives a public key Node parses as SPKI (%s)',
        async (_name, setUp) => {
            setUp()
            const seed = bytesToBase64(new Uint8Array(32).fill(3))
            const publicKey =
                await signingScheme(algorithm).getPublicKeyFromPrivate(seed)

            expect(
                createPublicKey({
                    key: Buffer.from(base64ToBytes(publicKey)),
                    format: 'der',
                    type: 'spki',
                }).asymmetricKeyType
            ).toBe(nodeKeyType)
        }
    )
})
