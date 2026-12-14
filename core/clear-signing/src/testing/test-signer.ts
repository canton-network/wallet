// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { createCantonPreparedTransactionDescriber } from '../describers/canton-prepared-transaction/index.ts'
import type { DescriberRegistry } from '../describers/describer.ts'
import { createDescriberRegistry } from '../describers/registry.ts'
import {
    ed25519PublicKey,
    SIGNATURE_SCHEME,
    signDescriptor,
    type TrustedKey,
} from '../signature/signature.ts'

/** A signing key that exists only for the run that made it, and the trust that goes with it. */
export interface TestSigner {
    /** Signs `json` with the key, appending one `ed25519` signature. */
    sign(json: unknown): Promise<Record<string, unknown>>
    /** The key as a trusted key, named `test`. */
    trustedKeys: readonly TrustedKey[]
    /** A registry whose describers trust `trustedKeys` and nothing else. */
    registry: DescriberRegistry
}

/**
 * A new Ed25519 key. Nothing is stored: the private key is gone with the run, so no signature of it
 * can be made again, and none made in an earlier run verifies against a later one. The repository
 * holds no private key.
 */
export async function createTestSigner(): Promise<TestSigner> {
    const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, [
        'sign',
        'verify',
    ])
    const privateKey = await crypto.subtle.exportKey('jwk', pair.privateKey)
    const trustedKeys: readonly TrustedKey[] = [
        {
            name: 'test',
            scheme: SIGNATURE_SCHEME,
            publicKey: ed25519PublicKey(privateKey),
        },
    ]
    return {
        sign: (json) => signDescriptor(json, privateKey),
        trustedKeys,
        registry: createDescriberRegistry([
            createCantonPreparedTransactionDescriber({ trustedKeys }),
        ]),
    }
}
