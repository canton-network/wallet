// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * Decodes a non-empty, standard Base64 string into bytes.
 *
 * Whitespace is ignored. URL-safe Base64 is not supported.
 *
 * @param value The Base64-encoded value.
 * @returns The decoded bytes.
 * @throws If the value is empty or malformed.
 */
export function base64ToBytes(value: string): Uint8Array {
    const normalized = value.replace(/\s/g, '')
    if (
        normalized.length === 0 ||
        normalized.length % 4 === 1 ||
        !/^[A-Za-z0-9+/]*={0,2}$/.test(normalized)
    ) {
        throw new Error('Invalid Base64 value')
    }

    try {
        const decoded = globalThis.atob(normalized)
        return Uint8Array.from(decoded, (character) => character.charCodeAt(0))
    } catch {
        throw new Error('Invalid Base64 value')
    }
}

/**
 * Encodes a byte array into a standard Base64 string.
 *
 * Processes the input in 32 KiB chunks to prevent call stack overflow
 * when spreading large arrays into `String.fromCharCode`.
 *
 * @param bytes The binary data to encode.
 * @returns A standard Base64-encoded string.
 */
export function bytesToBase64(bytes: Uint8Array): string {
    let binary = ''
    for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    }
    return btoa(binary)
}
