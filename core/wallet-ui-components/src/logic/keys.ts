// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

// Framework-agnostic helpers for picking a signing provider's key. Nothing in
// here may import Lit, React or any CSS.

import {
    fingerprint,
    type PublicKey,
} from '@canton-network/core-signing-scheme'
import type { Key } from '@canton-network/core-wallet-user-rpc-client'

/** Canton's fingerprints of keys, by public key */
export type KeyFingerprints = ReadonlyMap<PublicKey, string>

// As much of either end of a party ID as the wallet card shows
const EXCERPT_LENGTH = 10

/** Leaves out the public keys that Canton can't fingerprint */
export async function fingerprintKeys(
    publicKeys: PublicKey[]
): Promise<KeyFingerprints> {
    const fingerprints = new Map<PublicKey, string>()
    await Promise.all(
        publicKeys.map(async (publicKey) => {
            try {
                fingerprints.set(publicKey, await fingerprint(publicKey))
            } catch {
                // Not a key Canton knows, so it has no fingerprint to show
            }
        })
    )
    return fingerprints
}

/**
 * The start and the end of a public key or fingerprint, which fit where the
 * whole doesn't
 */
export function excerpt(value: string): string {
    if (value.length <= 2 * EXCERPT_LENGTH + 1) return value
    return `${value.slice(0, EXCERPT_LENGTH)}…${value.slice(-EXCERPT_LENGTH)}`
}

/**
 * The keys whose name contains the query, ignoring case, or whose whole
 * public key or fingerprint is the query, as when one is pasted. Parts of
 * either don't match, as a short one is in almost every key.
 */
export function filterKeys<K extends Pick<Key, 'name' | 'publicKey'>>(
    keys: K[],
    query: string,
    fingerprints: KeyFingerprints
): K[] {
    const value = query.trim()
    if (!value) return keys
    const needle = value.toLowerCase()
    return keys.filter(
        (key) =>
            key.name.toLowerCase().includes(needle) ||
            // Base64, in which case matters
            key.publicKey === value ||
            fingerprints.get(key.publicKey)?.toLowerCase() === needle
    )
}
