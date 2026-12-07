// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { expect, test } from 'vitest'

import { normalizeRegistryUrl } from './registry.ts'

const LOCAL_REGISTRY_URL = 'http://scan.localhost:4000'

test('normalizes registry URL aliases consistently', () => {
    expect(normalizeRegistryUrl(`${LOCAL_REGISTRY_URL}/registry/`)).toBe(
        LOCAL_REGISTRY_URL
    )
    expect(
        normalizeRegistryUrl(
            `${LOCAL_REGISTRY_URL}/registry/?ignored=true#fragment`
        )
    ).toBe(LOCAL_REGISTRY_URL)
    expect(
        normalizeRegistryUrl(
            'https://apps.da.com/registrar/operator::1234567890/'
        )
    ).toBe('https://apps.da.com/registrar/operator::1234567890')
})
