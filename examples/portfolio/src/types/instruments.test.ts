// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { PartyId } from '@canton-network/core-types'
import { expect, test } from 'vitest'

import { toRegistryInstrument } from './instruments.ts'

const LOCAL_REGISTRY_URL = 'http://scan.localhost:4000'

test('instrument mapping preserves registry and SDK fields', () => {
    const instrument = toRegistryInstrument({
        instrument: {
            id: 'Amulet',
            name: 'Amulet',
            symbol: 'AMT',
            decimals: 10,
            pauseInfo: undefined,
            paused: false,
            // oxlint-disable-next-line typescript/no-deprecated -- required by the token metadata API
            showAccountInputFields: false,
            supportedApis: {
                'splice-api-token-transfer-instruction-v2': 1,
                'splice-api-token-allocation-v1': 1,
                'splice-api-token-holding-v2': 1,
                'splice-api-token-allocation-instruction-v2': 1,
                'splice-api-token-metadata-v1': 1,
                'splice-api-token-allocation-v2': 1,
                'splice-api-token-transfer-events-v2': 1,
                'splice-api-token-transfer-instruction-v1': 1,
                'splice-api-token-holding-v1': 1,
                'splice-api-token-allocation-instruction-v1': 1,
            },
        },
        admin: 'DSO::1220admin' as PartyId,
        registryUrl: LOCAL_REGISTRY_URL,
    })

    expect(instrument).toEqual({
        id: 'Amulet',
        admin: 'DSO::1220admin',
        registryUrl: new URL(LOCAL_REGISTRY_URL).href,
        displayName: 'Amulet',
        name: 'Amulet',
        symbol: 'AMT',
        decimals: 10,
        pauseInfo: undefined,
        paused: false,
        capabilities: {
            allocation: ['v1', 'v2'],
            allocationInstruction: ['v1', 'v2'],
            allocationRequest: [],
            holding: ['v1', 'v2'],
            transferInstruction: ['v1', 'v2'],
        },
    })
})
