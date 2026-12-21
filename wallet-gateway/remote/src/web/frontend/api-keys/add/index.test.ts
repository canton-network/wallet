// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { fixture, waitUntil } from '@open-wc/testing-helpers'
import { html } from 'lit'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
    createMockUserClient,
    mockApiKeysPageFlow,
    mockRequest,
} from '../../__tests__/test-helpers.ts'

const { mockCreateUserClient, handleErrorToast, setLocationHref } = vi.hoisted(
    () => ({
        mockCreateUserClient: vi.fn(),
        handleErrorToast: vi.fn(),
        setLocationHref: vi.fn(),
    })
)

vi.mock('../../index.ts', () => ({}))
vi.mock('../../navigation.ts', () => ({ setLocationHref }))
vi.mock('../../rpc-client.ts', () => ({
    createUserClient: mockCreateUserClient,
}))
vi.mock('../../state-manager.ts', () => ({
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
import {
    ApiKeyGenerateEvent,
    type WgPageHeader,
} from '@canton-network/core-wallet-ui-components'

import type { UserUiAddApiKey } from './index.ts'

describe('UserUiAddApiKey', () => {
    let el: UserUiAddApiKey
    const componentFixture = html`<user-ui-add-api-key></user-ui-add-api-key>`

    beforeEach(async () => {
        mockCreateUserClient.mockReset()
        mockRequest.mockReset()
        handleErrorToast.mockReset()
        setLocationHref.mockReset()
        mockCreateUserClient.mockResolvedValue(createMockUserClient())
        mockApiKeysPageFlow([])
        el = await fixture<UserUiAddApiKey>(componentFixture)
    })

    afterEach(() => {
        // make sure toast is gone from DOM
        document.body.innerHTML = ''
    })

    it('renders the add-api-key form', () => {
        expect(
            el.shadowRoot?.querySelector<WgPageHeader>('wg-page-header')
                ?.heading
        ).toBe('Generate API key')
        expect(el.shadowRoot?.querySelector('api-key-form')).not.toBeNull()
    })

    it('calls generateApiKey when the form is saved', async () => {
        const form = el.shadowRoot?.querySelector('api-key-form')
        form?.dispatchEvent(new ApiKeyGenerateEvent({ name: 'New API Key' }))

        await waitUntil(() =>
            mockRequest.mock.calls.some(
                (c) => c[0]?.method === 'generateApiKey'
            )
        )

        expect(mockRequest).toHaveBeenCalledWith(
            expect.objectContaining({ method: 'generateApiKey' })
        )
    })

    it('navigates back when Back is clicked', () => {
        const backBtn = el.shadowRoot?.querySelector(
            'wg-back-link'
        ) as HTMLElement
        backBtn.click()

        expect(setLocationHref).toHaveBeenCalledWith(
            expect.stringContaining('/api-keys')
        )
    })

    it('calls handleErrorToast and clears loading when generateApiKey fails', async () => {
        mockRequest.mockImplementation(async ({ method }) => {
            if (method === 'generateApiKey') {
                throw new Error('generate failed')
            }
            return undefined
        })

        el.loading = true
        el.shadowRoot
            ?.querySelector('api-key-form')
            ?.dispatchEvent(new ApiKeyGenerateEvent({ name: 'New API Key' }))

        await waitUntil(() => handleErrorToast.mock.calls.length > 0)

        expect(handleErrorToast).toHaveBeenCalled()
        expect(el.loading).toBe(false)
        expect(setLocationHref).not.toHaveBeenCalled()
    })
})
