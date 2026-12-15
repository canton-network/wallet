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
    makeIdp,
    mockIdpsPageFlow,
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
import type { UserUiIdentityProviders } from './index.ts'

function getIdpCards(el: UserUiIdentityProviders) {
    return Array.from(
        el.shadowRoot?.querySelectorAll('idp-card') ?? []
    ) as unknown as Array<{ idp: { id: string } }>
}

function makeIdps(count: number) {
    return Array.from({ length: count }, (_, i) =>
        makeIdp({ id: `idp-${i + 1}` })
    )
}

function getPageHeader(el: HTMLElement) {
    return el.shadowRoot?.querySelector<WgPageHeader>('wg-page-header')
}

describe('UserUiIdentityProviders', () => {
    let el: UserUiIdentityProviders
    const componentFixture = html`<user-ui-identity-providers></user-ui-identity-providers>`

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

    it('renders identity provider cards after loading', async () => {
        mockIdpsPageFlow([makeIdp(), makeIdp({ id: 'idp-2' })])

        el = await fixture<UserUiIdentityProviders>(componentFixture)

        await waitUntil(() => getIdpCards(el).length === 2)

        expect(getPageHeader(el)?.heading).toBe('Identity Providers')
        expect(getIdpCards(el)).toHaveLength(2)
    })

    it('shows config-managed identity providers as read-only for admin users', async () => {
        mockIdpsPageFlow([makeIdp({ id: 'idp-1' }), makeIdp({ id: 'idp-2' })], {
            isAdmin: true,
            configManagedIds: ['idp-2'],
        })

        el = await fixture<UserUiIdentityProviders>(componentFixture)

        await waitUntil(() => getIdpCards(el).length === 2)

        const cards = Array.from(
            el.shadowRoot!.querySelectorAll('idp-card')
        ) as unknown as Array<{ readonly: boolean; configManaged: boolean }>
        expect(cards.map((card) => card.readonly)).toEqual([false, true])
        expect(cards.map((card) => card.configManaged)).toEqual([false, true])
    })

    it('shows empty state when there are no identity providers', async () => {
        mockIdpsPageFlow([])

        el = await fixture<UserUiIdentityProviders>(componentFixture)

        await waitUntil(() =>
            el.shadowRoot?.textContent?.includes(
                'No identity providers configured'
            )
        )

        expect(el.shadowRoot?.querySelectorAll('idp-card').length).toBe(0)
    })

    it('paginates identity providers on the first page', async () => {
        mockIdpsPageFlow(makeIdps(5))

        el = await fixture<UserUiIdentityProviders>(componentFixture)

        await waitUntil(() => el.idps.length === 5)

        expect(el.shadowRoot?.querySelector('wg-pagination')).not.toBeNull()
        expect(getIdpCards(el)).toHaveLength(4)
        expect(getIdpCards(el).map((c) => c.idp.id)).toEqual([
            'idp-1',
            'idp-2',
            'idp-3',
            'idp-4',
        ])
    })

    it('updates rendered cards when pagination changes page', async () => {
        mockIdpsPageFlow(makeIdps(5))

        el = await fixture<UserUiIdentityProviders>(componentFixture)
        await waitUntil(() => el.idps.length === 5)

        const pagination = el.shadowRoot?.querySelector('wg-pagination') as
            | (HTMLElement & { page: number })
            | null
        pagination?.dispatchEvent(new PageChangeEvent(2))

        await waitUntil(() => getIdpCards(el)[0]?.idp.id === 'idp-5')

        expect(pagination?.page).toBe(2)
        expect(getIdpCards(el)).toHaveLength(1)
        expect(getIdpCards(el)[0]?.idp.id).toBe('idp-5')
    })

    it('links the page info to the docs', async () => {
        mockIdpsPageFlow([makeIdp()])

        el = await fixture<UserUiIdentityProviders>(componentFixture)

        await waitUntil(() => getIdpCards(el).length === 1)

        expect(getPageHeader(el)?.help?.docsUrl).toBe(
            'https://docs.canton.network/integrations/wallet-gateway/operate/networks-and-identity#identity-providers'
        )
    })
})
