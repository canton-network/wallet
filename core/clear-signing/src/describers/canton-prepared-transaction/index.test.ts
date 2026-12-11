// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { SigningPayloadKind } from '@canton-network/core-clear-signing-lib'
import { describe, expect, it } from 'vitest'

import ping from '../../../examples/descriptors/canton-internal/ping.json'
import { signWithReferenceKey } from '../../testing/reference-key.ts'
import { cantonPreparedTransactionDescriber as describer } from './index.ts'

const bindingKey =
    'de2cc2f90eb523414ff54e899951dadd8789a4c07e0f71f6d6c9eaf57d412a54:Canton.Internal.Ping:Ping'

const { signatures: _signatures, ...unsigned } = ping as Record<string, unknown>

describe('the Canton prepared-transaction describer', () => {
    it('describes payloads of its kind', () => {
        expect(describer.kind).toBe(
            SigningPayloadKind.CantonPreparedTransaction
        )
    })

    it('accepts a valid descriptor whose signatures verify', async () => {
        const text = JSON.stringify(await signWithReferenceKey(unsigned))
        await expect(describer.checkDescriptor(text)).resolves.toEqual({
            ok: true,
            binding: {
                kind: SigningPayloadKind.CantonPreparedTransaction,
                bindingKey,
            },
        })
    })

    it('rejects a descriptor without a signature', async () => {
        const check = await describer.checkDescriptor(JSON.stringify(unsigned))
        expect(check).toEqual({ ok: false, problems: expect.any(Array) })
    })

    it('rejects a descriptor with a member name twice', async () => {
        const check = await describer.checkDescriptor('{"a":1,"a":2}')
        expect(check).toMatchObject({ ok: false })
    })

    it('rejects a descriptor the schema does not accept, and says so', async () => {
        const invalid = await signWithReferenceKey({
            ...unsigned,
            display: 'not a display',
        })
        const check = await describer.checkDescriptor(JSON.stringify(invalid))
        expect(check).toEqual({
            ok: false,
            problems: [
                expect.stringMatching(/^invalid clear-signing descriptor: /),
            ],
        })
    })

    it('rejects a descriptor whose signature does not verify', async () => {
        const signed = await signWithReferenceKey(unsigned)
        const tampered = {
            ...signed,
            metadata: { ...(signed.metadata as object), name: 'Another name' },
        }
        const check = await describer.checkDescriptor(JSON.stringify(tampered))
        expect(check).toMatchObject({ ok: false })
    })
})
