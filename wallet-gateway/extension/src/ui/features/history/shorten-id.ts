// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

const truncate = (value: string, maxLength: number) =>
    value.length <= maxLength ? value : `${value.slice(0, maxLength)}…`

/**
 * `value` cut to `maxLength` characters, or a party ID's hint and
 * fingerprint each cut to `maxLength`.
 */
export function shortenId(value: string, maxLength: number): string {
    const separator = value.indexOf('::')
    if (separator === -1) return truncate(value, maxLength)
    const hint = value.slice(0, separator)
    const fingerprint = value.slice(separator + 2)
    return `${truncate(hint, maxLength)}::${truncate(fingerprint, maxLength)}`
}
