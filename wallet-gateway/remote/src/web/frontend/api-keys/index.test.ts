// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    PageChangeEvent,
    type WgPageHeader,
} from '@canton-network/core-wallet-ui-components'
import { fixture, waitUntil } from '@open-wc/testing-helpers'
import { html } from 'lit'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
    createMockUserClient,
    makeApiKey,
    mockApiKeysPageFlow,
    mockRequest,
} from '../__tests__/test-helpers.ts'

const { mockCreateUserClient, handleErrorToast } = vi.hoisted(() => ({
    mockCreateUserClient: vi.fn(),
    handleErrorToast: vi.fn(),
}))

vi.mock('../index.ts', () => ({}))
vi.mock('../rpc-client.ts', () => ({
    createUserClient: mockCreateUserClient,
}))
vi.mock('../state-manager.ts', () => ({
    stateManager: {
        accessToken: { get: () => 'test-token' },
        currentOrigin: {
            get: vi.fn(),
            poll: vi.fn().mockResolvedValue('browserext'),
            set: vi.fn(),
            clear: vi.fn(),
        },
    },
}))
vi.mock('@canton-network/core-wallet-ui-components', async (importOriginal) => {
    const actual =
        await importOriginal<
            typeof import('@canton-network/core-wallet-ui-components')
        >()
    return { ...actual, handleErrorToast }
})

import './index.ts'
import type { UserUiApiKeys } from './index.ts'

function getApiKeyCards(el: UserUiApiKeys) {
    return Array.from(
        el.shadowRoot?.querySelectorAll('api-key-card') ?? []
    ) as unknown as Array<{ apiKey: { id: string } }>
}

function makeApiKeys(count: number) {
    return Array.from({ length: count }, (_, i) =>
        makeApiKey({ id: `api-key-${i + 1}`, name: `API Key ${i + 1}` })
    )
}

describe('UserUiApiKeys', () => {
    let el: UserUiApiKeys
    const componentFixture = html`<user-ui-api-keys></user-ui-api-keys>`

    beforeEach(() => {
        mockCreateUserClient.mockReset()
        mockRequest.mockReset()
        handleErrorToast.mockReset()
        mockCreateUserClient.mockResolvedValue(createMockUserClient())
    })

    afterEach(() => {
        // make sure toast is gone from DOM
        document.body.innerHTML = ''
    })

    it('renders API key cards after loading', async () => {
        mockApiKeysPageFlow([makeApiKey(), makeApiKey({ id: 'api-key-2' })])

        el = await fixture<UserUiApiKeys>(componentFixture)

        await waitUntil(() => getApiKeyCards(el).length === 2)

        expect(
            el.shadowRoot?.querySelector<WgPageHeader>('wg-page-header')
                ?.heading
        ).toBe('API Keys')
        expect(getApiKeyCards(el)).toHaveLength(2)
    })

    it('shows empty state when there are no API keys', async () => {
        mockApiKeysPageFlow([])

        el = await fixture<UserUiApiKeys>(componentFixture)

        await waitUntil(() =>
            el.shadowRoot?.textContent?.includes('No API keys configured')
        )

        expect(el.shadowRoot?.querySelectorAll('api-key-card').length).toBe(0)
    })

    it('shows the add button', async () => {
        mockApiKeysPageFlow([makeApiKey()])

        el = await fixture<UserUiApiKeys>(componentFixture)

        await waitUntil(() => getApiKeyCards(el).length === 1)

        expect(el.shadowRoot?.querySelector('.btn-add')).not.toBeNull()
    })

    it('paginates API keys on the first page', async () => {
        mockApiKeysPageFlow(makeApiKeys(6))

        el = await fixture<UserUiApiKeys>(componentFixture)

        await waitUntil(() => el.apiKeys.length === 6)

        expect(el.shadowRoot?.querySelector('wg-pagination')).not.toBeNull()
        expect(getApiKeyCards(el).map((c) => c.apiKey.id)).toEqual([
            'api-key-1',
            'api-key-2',
            'api-key-3',
            'api-key-4',
        ])
    })

    it('updates rendered cards when pagination changes page', async () => {
        mockApiKeysPageFlow(makeApiKeys(6))

        el = await fixture<UserUiApiKeys>(componentFixture)
        await waitUntil(() => el.apiKeys.length === 6)

        const pagination = el.shadowRoot?.querySelector('wg-pagination') as
            | (HTMLElement & { page: number })
            | null
        pagination?.dispatchEvent(new PageChangeEvent(2))

        await waitUntil(() => getApiKeyCards(el)[0]?.apiKey.id === 'api-key-5')

        expect(pagination?.page).toBe(2)
        expect(getApiKeyCards(el)).toHaveLength(2)
        expect(getApiKeyCards(el)[0]?.apiKey.id).toBe('api-key-5')
    })

    it('explains why API keys are unavailable and disables Generate', async () => {
        mockApiKeysPageFlow([], { apiKeysSupported: false })

        el = await fixture<UserUiApiKeys>(componentFixture)

        await waitUntil(() =>
            el.shadowRoot?.textContent?.includes('no service account auth')
        )
        expect(
            el.shadowRoot?.querySelector<HTMLButtonElement>('.btn-add')
                ?.disabled
        ).toBe(true)
    })

    it('enables Generate on a network that supports API keys', async () => {
        mockApiKeysPageFlow([])

        el = await fixture<UserUiApiKeys>(componentFixture)

        await waitUntil(
            () =>
                el.shadowRoot?.querySelector<HTMLButtonElement>('.btn-add')
                    ?.disabled === false
        )
    })
})
