// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest'

import { normalizeRegistryUrl } from './registry-url.ts'

describe('normalizeRegistryUrl', () => {
    it.each([
        ['https://scan.example.com/', 'https://scan.example.com'],
        ['https://scan.example.com/registry', 'https://scan.example.com'],
        ['https://scan.example.com/registry/', 'https://scan.example.com'],
        [
            'https://scan.example.com/api/scan//',
            'https://scan.example.com/api/scan',
        ],
        ['https://scan.example.com/?a=1#top', 'https://scan.example.com'],
        [
            'http://scan.localhost:4000/registry/?ignored=true#fragment',
            'http://scan.localhost:4000',
        ],
        [
            'https://apps.da.com/registrar/operator::1234567890/',
            'https://apps.da.com/registrar/operator::1234567890',
        ],
        ['  http://scan.localhost:4000  ', 'http://scan.localhost:4000'],
    ])('normalises %s', (input, expected) => {
        expect(normalizeRegistryUrl(input)).toBe(expected)
    })
})
