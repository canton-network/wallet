// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { fixture, waitUntil } from '@open-wc/testing-helpers'
import { html } from 'lit'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { request } = vi.hoisted(() => ({ request: vi.fn() }))

vi.mock('../index.ts', () => ({}))
vi.mock('../rpc-client.ts', () => ({
    createUserClient: () => Promise.resolve({ request }),
}))

import type { StoredDescriptor } from '../descriptors-store.ts'
import './index.ts'
import type { UserUiDescriptors } from './index.ts'

const KIND = 'canton-prepared-transaction'
const PONG = 'ab'.repeat(32)

function named(
    entityName: string,
    name: string,
    formats: unknown = { create: { intent: 'Create it' } }
): StoredDescriptor {
    return {
        kind: KIND,
        bindingKey: `${PONG}:Canton.Internal.Ping:${entityName}`,
        descriptor: JSON.stringify({
            $schema:
                'https://raw.githubusercontent.com/canton-network/wallet/main/api-specs/clear-signing/0.1.0/canton-clear-signing.schema.json',
            context: {
                preparedTransaction: {
                    template: {
                        packageId: PONG,
                        moduleName: 'Canton.Internal.Ping',
                        entityName,
                    },
                },
            },
            metadata: { version: '1.0.0', publisher: 'test', name },
            display: { formats },
        }),
    }
}

async function render(
    descriptors: StoredDescriptor[]
): Promise<UserUiDescriptors> {
    request.mockResolvedValue({ descriptors })
    const el = await fixture<UserUiDescriptors>(
        html`<user-ui-descriptors></user-ui-descriptors>`
    )
    await waitUntil(
        () =>
            request.mock.calls.some(
                (call) => call[0]?.method === 'listClearSigningDescriptors'
            ),
        'descriptors listed'
    )
    await el.updateComplete
    return el
}

const cards = (el: UserUiDescriptors) => [
    ...el.shadowRoot!.querySelectorAll('section.descriptor'),
]

describe('descriptors page', () => {
    beforeEach(() => {
        request.mockReset()
    })

    it('shows nothing when no descriptors are available', async () => {
        const el = await render([])
        expect(cards(el)).toEqual([])
    })

    it('shows a card for each descriptor, with its template and package', async () => {
        const el = await render([
            named('Pong', 'Pong descriptor'),
            named('Ping', 'Ping descriptor'),
        ])

        expect(cards(el)).toHaveLength(2)
        const pong = cards(el).find((c) =>
            c.textContent?.includes('Pong descriptor')
        )!
        expect(pong.textContent).toContain('Canton.Internal.Ping:Pong')
        expect(pong.textContent).toContain(PONG)
    })

    it('has nothing to upload or delete', async () => {
        const el = await render([named('Pong', 'Pong descriptor')])

        expect(el.shadowRoot!.querySelector('input, textarea')).toBeNull()
        expect(el.shadowRoot!.querySelector('button')).toBeNull()
    })

    it('shows a descriptor whose exercises field is not a list', async () => {
        const el = await render([
            named('Pong', 'Odd pong', {
                exercises: { Respond: { intent: 'Respond' } },
            }),
        ])

        expect(cards(el)).toHaveLength(1)
    })

    it('shows why a descriptor does not parse', async () => {
        const el = await render([
            {
                kind: KIND,
                bindingKey: `${PONG}:Canton.Internal.Ping:Pong`,
                descriptor: JSON.stringify({
                    $schema:
                        'https://example.org/canton-clear-signing/v1/schema.json',
                    metadata: { name: 'Stale pong' },
                }),
            },
        ])

        const card = cards(el)[0]!
        expect(card.querySelector('.text-danger')).not.toBeNull()
        expect(card.querySelector('pre')?.textContent).toContain('Stale pong')
    })

    it('shows a descriptor of another kind with its kind and binding key', async () => {
        const el = await render([
            {
                kind: 'eip712',
                bindingKey: 'domain/Order',
                descriptor: JSON.stringify({ metadata: { name: 'Order' } }),
            },
        ])

        const card = cards(el)[0]!
        expect(card.textContent).toContain('Order')
        expect(card.textContent).toContain('eip712')
        expect(card.textContent).toContain('domain/Order')
        expect(card.querySelector('.text-danger')).toBeNull()
    })

    it('shows the error when the descriptors cannot be loaded', async () => {
        request.mockRejectedValue(new Error('no connection'))
        const el = await fixture<UserUiDescriptors>(
            html`<user-ui-descriptors></user-ui-descriptors>`
        )
        await waitUntil(
            () => el.shadowRoot!.querySelector('.alert-danger') !== null,
            'error shown'
        )

        expect(
            el.shadowRoot!.querySelector('.alert-danger')?.textContent
        ).toContain('no connection')
        expect(cards(el)).toEqual([])
    })
})
