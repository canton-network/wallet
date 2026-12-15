// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { Meta, StoryObj } from '@storybook/react-vite'
import {
    findAllByShadowText,
    findByShadowRole,
    findByShadowText,
    queryByShadowRole,
    queryByShadowText,
} from 'shadow-dom-testing-library'
import { expect, fn } from 'storybook/test'

import { ScopeReview } from './ScopeReview.tsx'

const meta = {
    title: 'ScopeReview',
    component: ScopeReview,
    parameters: { layout: 'fullscreen' },
    args: {
        origin: 'https://dapp.example',
        requestedScopes: ['ledger:read', 'users:self'],
        networkScopes: ['openid', 'daml_ledger_api'],
        scopesSupport: 'supported',
        grantedScopes: [
            'openid',
            'daml_ledger_api',
            'ledger:read',
            'users:self',
            'ledger:act',
        ],
        onApprove: fn(),
        onDeny: fn(),
    },
} satisfies Meta<typeof ScopeReview>

export default meta

type Story = StoryObj<typeof meta>

export const MoreAccess: Story = {
    play: async ({ args, canvasElement, userEvent }) => {
        await expect(
            await findByShadowText(
                canvasElement,
                /will get more access than it requested/
            )
        ).toBeInTheDocument()
        await expect(
            await findByShadowText(canvasElement, 'Added')
        ).toBeInTheDocument()
        await expect(
            await findAllByShadowText(canvasElement, 'Granted')
        ).toHaveLength(2)
        // The network's own scopes are not listed as the dApp's
        await expect(
            queryByShadowText(canvasElement, 'daml_ledger_api')
        ).not.toBeInTheDocument()

        await userEvent.click(
            await findByShadowRole(canvasElement, 'button', {
                name: 'Connect',
            })
        )
        await expect(args.onApprove).toHaveBeenCalledOnce()
        await userEvent.click(
            await findByShadowRole(canvasElement, 'button', { name: 'Cancel' })
        )
        await expect(args.onDeny).toHaveBeenCalledOnce()
    },
}

export const AsRequested: Story = {
    args: {
        grantedScopes: [
            'openid',
            'daml_ledger_api',
            'ledger:read',
            'users:self',
        ],
    },
    play: async ({ args, canvasElement, userEvent }) => {
        await expect(
            await findByShadowText(
                canvasElement,
                /will get the access scopes it requested/
            )
        ).toBeInTheDocument()
        await expect(
            await findByShadowRole(canvasElement, 'heading', {
                name: 'Ledger access scopes',
            })
        ).toBeInTheDocument()
        await expect(
            await findAllByShadowText(canvasElement, 'Granted')
        ).toHaveLength(2)
        await expect(
            queryByShadowRole(canvasElement, 'heading', {
                name: 'Unrecognized scopes',
            })
        ).not.toBeInTheDocument()

        await userEvent.click(
            await findByShadowRole(canvasElement, 'button', { name: 'Connect' })
        )
        await expect(args.onApprove).toHaveBeenCalledOnce()
    },
}

export const AsRequestedUnrecognized: Story = {
    args: {
        requestedScopes: ['ledger:read', 'users:self', 'made:up'],
        grantedScopes: [
            'openid',
            'daml_ledger_api',
            'ledger:read',
            'users:self',
            'offline_access',
        ],
    },
    play: async ({ canvasElement }) => {
        // Unrecognized scopes don't change the outcome, as their effect is unknown
        await expect(
            await findByShadowText(
                canvasElement,
                /will get the access scopes it requested/
            )
        ).toBeInTheDocument()
        await expect(
            await findByShadowRole(canvasElement, 'heading', {
                name: 'Unrecognized scopes',
            })
        ).toBeInTheDocument()
        await expect(
            await findByShadowText(canvasElement, 'Added')
        ).toBeInTheDocument()
        await expect(
            await findByShadowText(canvasElement, 'Missing')
        ).toBeInTheDocument()
        await expect(
            await findByShadowText(canvasElement, 'made:up')
        ).toBeInTheDocument()
    },
}

export const FullAccess: Story = {
    args: {
        grantedScopes: ['openid', 'daml_ledger_api', 'offline_access'],
    },
    play: async ({ canvasElement }) => {
        await expect(
            await findByShadowText(canvasElement, /will get full ledger access/)
        ).toBeInTheDocument()
        await expect(
            await findAllByShadowText(canvasElement, 'Missing')
        ).toHaveLength(2)
        await expect(
            await findByShadowRole(canvasElement, 'heading', {
                name: 'Unrecognized scopes',
            })
        ).toBeInTheDocument()
        await expect(
            await findByShadowText(canvasElement, 'offline_access')
        ).toBeInTheDocument()
        await expect(
            await findByShadowText(canvasElement, 'Added')
        ).toBeInTheDocument()
    },
}

export const DifferentAccess: Story = {
    args: {
        grantedScopes: [
            'openid',
            'daml_ledger_api',
            'ledger:read',
            'ledger:act',
        ],
    },
    play: async ({ canvasElement }) => {
        await expect(
            await findByShadowText(
                canvasElement,
                /will get different access than it requested/
            )
        ).toBeInTheDocument()
        await expect(
            await findByShadowText(canvasElement, 'Added')
        ).toBeInTheDocument()
        await expect(
            await findByShadowText(canvasElement, 'Missing')
        ).toBeInTheDocument()
    },
}

export const LessAccess: Story = {
    args: {
        grantedScopes: ['openid', 'daml_ledger_api', 'ledger:read'],
    },
    play: async ({ canvasElement }) => {
        await expect(
            await findByShadowText(
                canvasElement,
                /will get less access than it requested/
            )
        ).toBeInTheDocument()
        await expect(
            await findByShadowText(canvasElement, /may not allow these scopes/)
        ).toBeInTheDocument()
        await expect(
            queryByShadowText(canvasElement, 'Added')
        ).not.toBeInTheDocument()
    },
}

export const LimitedAccess: Story = {
    args: {
        requestedScopes: [],
        grantedScopes: ['openid', 'daml_ledger_api', 'ledger:read'],
    },
    play: async ({ canvasElement }) => {
        await expect(
            await findByShadowText(canvasElement, /access will be limited/)
        ).toBeInTheDocument()
        await expect(
            await findByShadowText(canvasElement, 'Granted')
        ).toBeInTheDocument()
        await expect(
            queryByShadowText(canvasElement, 'Added')
        ).not.toBeInTheDocument()
    },
}

export const Unrestricted: Story = {
    args: {
        requestedScopes: [],
        grantedScopes: ['openid', 'daml_ledger_api'],
    },
    play: async ({ canvasElement }) => {
        await expect(
            await findByShadowText(canvasElement, /will get full ledger access/)
        ).toBeInTheDocument()
        await expect(
            await findByShadowText(
                canvasElement,
                "It didn't request any ledger access scopes."
            )
        ).toBeInTheDocument()
    },
}

export const Unsupported: Story = {
    args: { scopesSupport: 'unsupported' },
    play: async ({ canvasElement }) => {
        await expect(
            await findByShadowText(canvasElement, /will get full ledger access/)
        ).toBeInTheDocument()
        await expect(
            await findAllByShadowText(canvasElement, 'Not enforced')
        ).toHaveLength(2)
        await expect(
            await findByShadowText(canvasElement, /need Canton 3.8 or later/)
        ).toBeInTheDocument()
        // Which scopes the token has doesn't matter when the ledger ignores them
        await expect(
            queryByShadowText(canvasElement, 'Added')
        ).not.toBeInTheDocument()
    },
}

export const UnsupportedUnrecognized: Story = {
    args: {
        scopesSupport: 'unsupported',
        requestedScopes: ['made:up'],
        grantedScopes: ['openid', 'daml_ledger_api', 'made:up'],
    },
    play: async ({ canvasElement }) => {
        await expect(
            await findByShadowText(canvasElement, /will get full ledger access/)
        ).toBeInTheDocument()
        await expect(
            await findByShadowRole(canvasElement, 'heading', {
                name: 'Unrecognized scopes',
            })
        ).toBeInTheDocument()
        await expect(
            await findByShadowText(canvasElement, 'made:up')
        ).toBeInTheDocument()
        // Nothing is known about what unrecognized scopes do, so they're only compared with the token
        await expect(
            await findByShadowText(canvasElement, 'Granted')
        ).toBeInTheDocument()
        await expect(
            queryByShadowText(canvasElement, 'Not enforced')
        ).not.toBeInTheDocument()
        await expect(
            queryByShadowRole(canvasElement, 'heading', {
                name: 'Ledger access scopes',
            })
        ).not.toBeInTheDocument()
        await expect(
            queryByShadowRole(canvasElement, 'button', {
                name: 'About made:up',
            })
        ).not.toBeInTheDocument()
    },
}

export const Unconfirmed: Story = {
    args: { scopesSupport: 'unknown' },
    play: async ({ canvasElement }) => {
        await expect(
            await findByShadowText(canvasElement, /may get full ledger access/)
        ).toBeInTheDocument()
        // The comparison still shows what the token gives if the validator enforces it
        await expect(
            await findByShadowText(canvasElement, 'Added')
        ).toBeInTheDocument()
    },
}

export const Busy: Story = {
    args: { busy: true },
    play: async ({ canvasElement }) => {
        await expect(
            await findByShadowRole(canvasElement, 'button', {
                name: 'Connect',
            })
        ).toBeDisabled()
        await expect(
            await findByShadowRole(canvasElement, 'button', { name: 'Cancel' })
        ).toBeDisabled()
    },
}
