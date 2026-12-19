// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import canonicalizeJson from 'canonicalize'

export class CanonicalizeError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'CanonicalizeError'
    }
}

/**
 * The RFC 8785 canonical JSON text of `value`.
 *
 * The `canonicalize` package sorts property names by UTF-16 code unit, serializes strings and
 * numbers by the ECMAScript `JSON.stringify` rules the RFC adopts, and rejects lone surrogates and
 * non-finite numbers, because a signature over them would not be portable. Its failures are
 * reported as a `CanonicalizeError`.
 */
export function canonicalize(value: unknown): string {
    let text: string | undefined
    try {
        text = canonicalizeJson(value)
    } catch (err) {
        throw new CanonicalizeError(
            err instanceof Error ? err.message : 'value must be JSON'
        )
    }
    if (text === undefined) throw new CanonicalizeError('value must be JSON')
    return text
}
