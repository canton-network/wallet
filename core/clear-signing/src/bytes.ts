// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { base64ToBytes, bytesToBase64 } from '@canton-network/core-types'

/**
 * Decodes canonical standard base64: padded, no whitespace, zero trailing bits. One byte string has
 * exactly one accepted encoding, so an encoded value can be compared as text.
 *
 * @throws Error when `b64` is not canonical
 */
export function fromBase64(b64: string): Uint8Array {
    const bytes = base64ToBytes(b64)
    if (bytesToBase64(bytes) !== b64) {
        throw new Error('Base64 value is not canonical')
    }
    return bytes
}
