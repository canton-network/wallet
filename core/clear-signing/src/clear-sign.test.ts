// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type {
    ClearSigningResult,
    SigningPayload,
} from '@canton-network/core-clear-signing-lib'
import { describe, expect, it, vi } from 'vitest'

import { clearSign, createClearSigner } from './clear-sign.ts'
import type { Describer } from './describers/describer.ts'
import { createDescriberRegistry } from './describers/registry.ts'

const result: ClearSigningResult = { operations: [] }

function fakeDescriber(kind: string): Describer {
    return {
        kind,
        describe: vi.fn(async () => result),
        supportsDescriptor: () => false,
        checkDescriptor: async () => ({ ok: false, problems: [] }),
    }
}

const payloadOfKind = (kind: unknown) => ({ kind }) as unknown as SigningPayload

describe('clearSign', () => {
    it('hands the payload and the descriptors to the describer of the payload kind', async () => {
        const wanted = fakeDescriber('wanted')
        const other = fakeDescriber('other')
        const registry = createDescriberRegistry([other, wanted])
        const payload = payloadOfKind('wanted')

        await expect(
            clearSign({ payload, descriptors: ['d1', 'd2'] }, registry)
        ).resolves.toBe(result)

        expect(wanted.describe).toHaveBeenCalledWith(payload, ['d1', 'd2'])
        expect(other.describe).not.toHaveBeenCalled()
    })

    it.each([['unknown'], [undefined], [42]])(
        'rejects a payload whose kind %s no describer supports',
        async (kind) => {
            const registry = createDescriberRegistry([fakeDescriber('wanted')])
            await expect(
                clearSign(
                    { payload: payloadOfKind(kind), descriptors: [] },
                    registry
                )
            ).rejects.toMatchObject({ code: 'UNSUPPORTED_PAYLOAD' })
        }
    )

    it('lets the error of the describer through', async () => {
        const describer = fakeDescriber('wanted')
        const failure = new Error('cannot describe')
        vi.mocked(describer.describe).mockRejectedValue(failure)
        await expect(
            clearSign(
                { payload: payloadOfKind('wanted'), descriptors: [] },
                createDescriberRegistry([describer])
            )
        ).rejects.toBe(failure)
    })
})

describe('createClearSigner', () => {
    it('describes with the registry it was made with', async () => {
        const describer = fakeDescriber('wanted')
        const signer = createClearSigner(createDescriberRegistry([describer]))
        await expect(
            signer.clearSign({
                payload: payloadOfKind('wanted'),
                descriptors: [],
            })
        ).resolves.toBe(result)
    })
})
