// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { parse as parseLossless } from 'lossless-json'

/**
 * Parses text that RFC 8785 can sign faithfully.
 *
 * `JSON.parse` keeps the last of a duplicated member name and accepts a lone surrogate. RFC 8785
 * requires I-JSON (RFC 7493), which forbids both. A descriptor is text until this has accepted
 * it, so a duplicate cannot be dropped before the signature is checked.
 *
 * ```ts
 * // A duplicate: JSON.parse silently keeps the last member, while a reader that keeps the first
 * // sees another document. This throws, because the values differ.
 * JSON.parse('{"to":"Bob","to":"Mallory"}') // { to: 'Mallory' }
 *
 * // A lone surrogate: "\ud800" is not a character. UTF-8 encoding replaces it with U+FFFD, so
 * // two different strings would be signed as the same bytes. This throws.
 * JSON.parse('"\\ud800"') // '\ud800', which is not '\ufffd' but encodes to the same bytes
 * ```
 *
 * `lossless-json` rejects duplicate members, malformed text and trailing data. `JSON.parse` then
 * produces the value, so a member named `__proto__` is an own data property, and the walk rejects
 * what only a value can show: a lone surrogate or a number that overflows to infinity.
 */
export class StrictJsonError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'StrictJsonError'
    }
}

/** Parses `text` as I-JSON. @throws StrictJsonError */
export function parseJsonStrict(text: string): unknown {
    try {
        // The result is dropped: lossless-json is here for what it refuses.
        parseLossless(text)
        const value: unknown = JSON.parse(text)
        assertI(value, '$')
        return value
    } catch (err) {
        if (err instanceof StrictJsonError) throw err
        // A SyntaxError of either parser, or the engine's stack overflow on very deep nesting.
        throw new StrictJsonError(
            err instanceof RangeError
                ? 'nesting is too deep for this parser'
                : err instanceof Error
                  ? err.message
                  : 'invalid JSON'
        )
    }
}

function assertI(value: unknown, path: string): void {
    if (typeof value === 'string') {
        if (!value.isWellFormed()) {
            throw new StrictJsonError(`lone surrogate in a string at ${path}`)
        }
    } else if (typeof value === 'number') {
        if (!Number.isFinite(value)) {
            throw new StrictJsonError(`number is not finite at ${path}`)
        }
    } else if (Array.isArray(value)) {
        value.forEach((item, i) => assertI(item, `${path}[${i}]`))
    } else if (typeof value === 'object' && value !== null) {
        for (const [key, member] of Object.entries(value)) {
            if (!key.isWellFormed()) {
                throw new StrictJsonError(`lone surrogate in a name at ${path}`)
            }
            assertI(member, `${path}.${key}`)
        }
    }
}
