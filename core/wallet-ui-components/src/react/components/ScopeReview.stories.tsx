// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { Meta, StoryObj } from '@storybook/react-vite'
import {
    findByShadowRole,
    findByShadowText,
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

export const ExtraScopes: Story = {
    play: async ({ args, canvasElement, userEvent }) => {
        await expect(
            await findByShadowText(
                canvasElement,
                /was granted scopes it didn't request/
            )
        ).toBeInTheDocument()
        await expect(
            await findByShadowText(canvasElement, /these ledger access scopes/)
        ).toBeInTheDocument()
        await expect(
            await findByShadowText(canvasElement, /Not requested, but granted/)
        ).toBeInTheDocument()
        // The network's own scopes are not listed as the dApp's
        await expect(
            queryByShadowText(canvasElement, 'daml_ledger_api')
        ).not.toBeInTheDocument()

        await userEvent.click(
            await findByShadowRole(canvasElement, 'button', { name: 'Approve' })
        )
        await expect(args.onApprove).toHaveBeenCalledOnce()
        await userEvent.click(
            await findByShadowRole(canvasElement, 'button', { name: 'Deny' })
        )
        await expect(args.onDeny).toHaveBeenCalledOnce()
    },
}

export const FullAccess: Story = {
    args: {
        grantedScopes: ['openid', 'daml_ledger_api', 'offline_access'],
    },
    play: async ({ canvasElement }) => {
        await expect(
            await findByShadowText(
                canvasElement,
                /None of the requested scopes were granted/
            )
        ).toBeInTheDocument()
        await expect(
            queryByShadowText(canvasElement, /these ledger access scopes/)
        ).not.toBeInTheDocument()
        await expect(
            await findByShadowText(canvasElement, /Requested, but not granted/)
        ).toBeInTheDocument()
        await expect(
            await findByShadowText(
                canvasElement,
                /not recognized by Wallet Gateway/
            )
        ).toBeInTheDocument()
    },
}

export const MissingScopes: Story = {
    args: {
        grantedScopes: ['openid', 'daml_ledger_api', 'ledger:read'],
    },
    play: async ({ canvasElement }) => {
        await expect(
            await findByShadowText(
                canvasElement,
                /wasn't granted all the scopes it requested/
            )
        ).toBeInTheDocument()
        await expect(
            await findByShadowText(canvasElement, /Requested, but not granted/)
        ).toBeInTheDocument()
        await expect(
            queryByShadowText(canvasElement, /Not requested, but granted/)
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
            await findByShadowText(
                canvasElement,
                /requested full ledger access, but was only granted/
            )
        ).toBeInTheDocument()
        await expect(
            await findByShadowText(canvasElement, /Not requested, but granted/)
        ).toBeInTheDocument()
        await expect(
            queryByShadowText(canvasElement, /Requested, but not granted/)
        ).not.toBeInTheDocument()
    },
}

export const Busy: Story = {
    args: { busy: true },
    play: async ({ canvasElement }) => {
        await expect(
            await findByShadowRole(canvasElement, 'button', { name: 'Approve' })
        ).toBeDisabled()
        await expect(
            await findByShadowRole(canvasElement, 'button', { name: 'Deny' })
        ).toBeDisabled()
    },
}
