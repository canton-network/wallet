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
    makePublicNetwork,
    mockNetworksPageFlow,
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
import type { UserUiNetworks } from './index.ts'

function getNetworkCards(el: UserUiNetworks) {
    return Array.from(
        el.shadowRoot?.querySelectorAll('network-card') ?? []
    ) as unknown as Array<{
        network: { id: string }
        activeSession: boolean
    }>
}

function makeNetworks(count: number) {
    return Array.from({ length: count }, (_, i) =>
        makePublicNetwork({ id: `net-${i + 1}`, name: `Network ${i + 1}` })
    )
}

function getPageHeader(el: HTMLElement) {
    return el.shadowRoot?.querySelector<WgPageHeader>('wg-page-header')
}

describe('UserUiNetworks', () => {
    let el: UserUiNetworks
    const componentFixture = html`<user-ui-networks></user-ui-networks>`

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

    it('renders network cards after loading', async () => {
        mockNetworksPageFlow([
            makePublicNetwork(),
            makePublicNetwork({ id: 'net-2' }),
        ])

        el = await fixture<UserUiNetworks>(componentFixture)

        await waitUntil(() => getNetworkCards(el).length === 2)

        expect(getPageHeader(el)?.heading).toBe('Networks')
        expect(getNetworkCards(el)).toHaveLength(2)
    })

    it('shows empty state when there are no networks', async () => {
        mockNetworksPageFlow([])

        el = await fixture<UserUiNetworks>(componentFixture)

        await waitUntil(() =>
            el.shadowRoot?.textContent?.includes('No networks configured')
        )

        expect(el.shadowRoot?.querySelectorAll('network-card').length).toBe(0)
    })

    it('shows the add button for admin users', async () => {
        mockNetworksPageFlow([makePublicNetwork()], { isAdmin: true })

        el = await fixture<UserUiNetworks>(componentFixture)

        await waitUntil(() => getNetworkCards(el).length === 1)

        expect(el.shadowRoot?.querySelector('.btn-add')).not.toBeNull()
    })

    it('hides the add button for non-admin users', async () => {
        mockNetworksPageFlow([makePublicNetwork()], { isAdmin: false })

        el = await fixture<UserUiNetworks>(componentFixture)

        await waitUntil(() => getNetworkCards(el).length === 1)

        expect(el.shadowRoot?.querySelector('.btn-add')).toBeNull()
    })

    it('shows config-managed networks as read-only for admin users', async () => {
        mockNetworksPageFlow(
            [
                makePublicNetwork({ id: 'net-1' }),
                makePublicNetwork({ id: 'net-2' }),
            ],
            { isAdmin: true, configManagedIds: ['net-1'] }
        )

        el = await fixture<UserUiNetworks>(componentFixture)

        await waitUntil(() => getNetworkCards(el).length === 2)

        const cards = Array.from(
            el.shadowRoot!.querySelectorAll('network-card')
        ) as unknown as Array<{ readonly: boolean; configManaged: boolean }>
        expect(cards.map((card) => card.readonly)).toEqual([true, false])
        expect(cards.map((card) => card.configManaged)).toEqual([true, false])
    })

    it('marks a network connected only when session status is connected', async () => {
        const network = makePublicNetwork({ id: 'net-1' })
        mockRequest.mockImplementation(async ({ method }) => {
            if (method === 'listNetworks') {
                return { networks: [network] }
            }
            if (method === 'listSessions') {
                return {
                    sessions: [
                        {
                            id: 'sess-1',
                            network: { id: 'net-1' },
                            status: 'disconnected',
                            accessToken: 'token',
                        },
                    ],
                }
            }
            if (method === 'getUser') {
                return { userId: 'user-1', isAdmin: false }
            }
            return undefined
        })

        el = await fixture<UserUiNetworks>(componentFixture)

        await waitUntil(() => getNetworkCards(el).length === 1)

        expect(getNetworkCards(el)[0]?.activeSession).toBe(false)
    })

    it('paginates networks on the first page', async () => {
        mockNetworksPageFlow(makeNetworks(4))

        el = await fixture<UserUiNetworks>(componentFixture)

        await waitUntil(() => el.networks.length === 4)

        expect(el.shadowRoot?.querySelector('wg-pagination')).not.toBeNull()
        expect(getNetworkCards(el).map((c) => c.network.id)).toEqual([
            'net-1',
            'net-2',
            'net-3',
        ])
    })

    it('updates rendered cards when pagination changes page', async () => {
        mockNetworksPageFlow(makeNetworks(4))

        el = await fixture<UserUiNetworks>(componentFixture)
        await waitUntil(() => el.networks.length === 4)

        const pagination = el.shadowRoot?.querySelector('wg-pagination') as
            | (HTMLElement & { page: number })
            | null
        pagination?.dispatchEvent(new PageChangeEvent(2))

        await waitUntil(() => getNetworkCards(el)[0]?.network.id === 'net-4')

        expect(pagination?.page).toBe(2)
        expect(getNetworkCards(el)).toHaveLength(1)
        expect(getNetworkCards(el)[0]?.network.id).toBe('net-4')
    })

    it('links the page info to the docs', async () => {
        mockNetworksPageFlow([makePublicNetwork()], { isAdmin: false })

        el = await fixture<UserUiNetworks>(componentFixture)

        await waitUntil(() => getNetworkCards(el).length === 1)

        expect(getPageHeader(el)?.help?.docsUrl).toBe(
            'https://docs.canton.network/integrations/wallet-gateway/operate/networks-and-identity#networks'
        )
    })
})
