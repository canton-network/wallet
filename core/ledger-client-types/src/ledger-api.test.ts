// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expectTypeOf, it } from 'vitest'

import type { LedgerApiCallParams, LedgerApiResultFor } from './index.ts'

type Call<Resource extends string, Method extends string> = Extract<
    LedgerApiCallParams,
    { resource: Resource; requestMethod: Method }
>

describe('LedgerApiResultFor', () => {
    it('types a call by its resource and request method', () => {
        expectTypeOf<
            LedgerApiResultFor<Call<'/v2/version', 'get'>>
        >().toHaveProperty('version')
    })

    it('keeps each call of a union paired with its own method', () => {
        type Parties = LedgerApiResultFor<Call<'/v2/parties', 'get'>>
        type CreateUser = LedgerApiResultFor<Call<'/v2/users', 'post'>>

        expectTypeOf<
            LedgerApiResultFor<
                Call<'/v2/parties', 'get'> | Call<'/v2/users', 'post'>
            >
        >().toEqualTypeOf<Parties | CreateUser>()
    })
})
