// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { HttpUrl } from '@canton-network/core-types'

/**
 * A registry's base URL, without a trailing slash or `/registry`, a query
 * or a hash, so that two spellings of one registry compare equal. Throws
 * on an invalid URL.
 */
export const normalizeRegistryUrl = (registryUrl: string): string => {
    const normalized = new URL(registryUrl.trim())
    normalized.pathname = normalized.pathname
        .replace(/\/+$/, '')
        .replace(/\/registry$/, '')
    normalized.search = ''
    normalized.hash = ''
    return normalized.toString().replace(/\/+$/, '')
}

/** Whether `registryUrl` is a valid plain-`http` URL. */
export const isInsecureRegistryUrl = (registryUrl: string): boolean => {
    const result = HttpUrl.safeParse(registryUrl)
    return result.success && new URL(result.data).protocol === 'http:'
}
