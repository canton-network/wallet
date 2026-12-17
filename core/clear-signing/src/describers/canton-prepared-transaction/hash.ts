// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { HashingSchemeVersion as SchemeName } from '@canton-network/core-clear-signing-lib'
import { HashingSchemeVersion } from '@canton-network/core-ledger-proto'
import { computePreparedTransactionHash } from '@canton-network/core-tx-hashing'
import { bytesToBase64 } from '@canton-network/core-types'

import { ClearSignError, causeMessage } from '../../errors.ts'

type SupportedScheme =
    | HashingSchemeVersion.V2
    | HashingSchemeVersion.V3
    | HashingSchemeVersion.V4

const SCHEMES: Readonly<Record<SchemeName, SupportedScheme>> = {
    HASHING_SCHEME_VERSION_V2: HashingSchemeVersion.V2,
    HASHING_SCHEME_VERSION_V3: HashingSchemeVersion.V3,
    HASHING_SCHEME_VERSION_V4: HashingSchemeVersion.V4,
}

/**
 * The hashing scheme a payload names, as prepare returns `hashingSchemeVersion`.
 *
 * @throws ClearSignError `UNSUPPORTED_PAYLOAD` when the name is not a supported scheme
 */
export function hashingScheme(name: unknown): SupportedScheme {
    const scheme =
        typeof name === 'string' && Object.hasOwn(SCHEMES, name)
            ? SCHEMES[name as SchemeName]
            : undefined
    if (scheme === undefined) {
        throw new ClearSignError(
            'UNSUPPORTED_PAYLOAD',
            `hashing scheme ${JSON.stringify(name)} is not supported; expected one of ${Object.keys(SCHEMES).join(', ')}`
        )
    }
    return scheme
}

/**
 * Whether `preparedTransaction` hashes to `expectedHash` under `scheme`. The hash is computed from
 * the bytes.
 *
 * @throws ClearSignError `HASH_UNVERIFIABLE` when the scheme refuses the transaction
 */
export async function hashesTo(
    preparedTransaction: string,
    expectedHash: string,
    scheme: SupportedScheme
): Promise<boolean> {
    let digest: Uint8Array
    try {
        digest = await computePreparedTransactionHash(
            preparedTransaction,
            scheme
        )
    } catch (err) {
        throw new ClearSignError(
            'HASH_UNVERIFIABLE',
            `cannot hash the prepared transaction: ${causeMessage(err)}`,
            err
        )
    }
    return bytesToBase64(digest) === expectedHash
}
