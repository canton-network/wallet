// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { DappSyncProvider } from '@canton-network/core-provider-dapp'
import { describe, expectTypeOf, it } from 'vitest'

import type { SDKOptions } from '../../index.ts'

describe('SDK options', () => {
    it('accept a CIP-103 dApp provider as the ledger provider', () => {
        expectTypeOf<{
            ledgerProvider: DappSyncProvider
        }>().toExtend<SDKOptions>()
    })
})
