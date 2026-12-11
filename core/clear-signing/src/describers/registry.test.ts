// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { SigningPayloadKind } from '@canton-network/core-clear-signing-lib'
import { describe, expect, it } from 'vitest'

import pingJson from '../../examples/descriptors/canton-internal/ping.json'
import { cantonPreparedTransactionDescriber } from './canton-prepared-transaction/index.ts'
import type { Describer } from './describer.ts'
import {
    createDescriberRegistry,
    defaultDescriberRegistry,
} from './registry.ts'

const other: Describer = {
    kind: 'other',
    describe: async () => ({ operations: [] }),
    supportsDescriptor: (text) => text === 'other-descriptor',
    checkDescriptor: async () => ({ ok: false, problems: [] }),
}

describe('the default registry', () => {
    it('has the describer for Canton prepared transactions', () => {
        expect(
            defaultDescriberRegistry.getDescriberByKind(
                SigningPayloadKind.CantonPreparedTransaction
            )
        ).toBe(cantonPreparedTransactionDescriber)
    })

    it('has no describer for another kind', () => {
        expect(
            defaultDescriberRegistry.getDescriberByKind('eip712')
        ).toBeUndefined()
    })

    it('finds the describer a descriptor names by its schema', () => {
        expect(
            defaultDescriberRegistry.getDescriberForDescriptor(
                JSON.stringify(pingJson)
            )
        ).toBe(cantonPreparedTransactionDescriber)
    })

    it.each([
        ['{"$schema":"https://example.org/other"}'],
        ['not json'],
        ['{}'],
    ])('finds no describer for the descriptor %s', (text) => {
        expect(
            defaultDescriberRegistry.getDescriberForDescriptor(text)
        ).toBeUndefined()
    })
})

describe('createDescriberRegistry', () => {
    it('finds a describer by kind and by descriptor', () => {
        const registry = createDescriberRegistry([
            cantonPreparedTransactionDescriber,
            other,
        ])
        expect(registry.getDescriberByKind('other')).toBe(other)
        expect(registry.getDescriberForDescriptor('other-descriptor')).toBe(
            other
        )
    })

    it('refuses two describers of one kind', () => {
        expect(() => createDescriberRegistry([other, other])).toThrow(
            "more than one describer for kind 'other'"
        )
    })
})
