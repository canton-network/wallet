// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { fingerprint } from '@canton-network/core-signing-scheme'
import type { Key } from '@canton-network/core-wallet-user-rpc-client'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState, type ComponentProps } from 'react'
import {
    findByShadowRole,
    findByShadowText,
    queryByShadowRole,
} from 'shadow-dom-testing-library'
import { expect, fn, waitFor } from 'storybook/test'

import { fillField } from '../__tests__/fields.ts'
import { mlDsaPublicKey, pickKey } from '../__tests__/keys.ts'
import { WalletEditForm } from './WalletEditForm.tsx'

// Ed25519 and ML-DSA-65 public keys, which have fingerprints
const pk1 = 'MCowBQYDK2VwAyEAAYxKgatZnK/YPTxvl9OeoHV/oU/RpCj9rp4ezXBgp1Q='
const pk2 = 'MCowBQYDK2VwAyEAan46HnzTG+NzcjtT9qecKXQUpqPgpvFzYkgHasT0uWk='

const keys: Key[] = [
    { id: 'key1', name: 'Key 1', publicKey: pk1 },
    { id: 'key2', name: 'Key 2', publicKey: pk2 },
    { id: 'key3', name: 'Key 3', publicKey: mlDsaPublicKey },
]

const meta = {
    title: 'WalletEditForm',
    component: WalletEditForm,
    args: {
        partyId: 'alice::1220abcd',
        signingProviders: [
            { id: 'participant', label: 'Participant Node' },
            { id: 'fireblocks', label: 'Fireblocks' },
        ],
        publicKeys: keys,
        onWalletEdit: fn(),
        onSigningProviderChange: fn(),
    },
} satisfies Meta<typeof WalletEditForm>

export default meta

type Story = StoryObj<typeof meta>

const findSigningProvider = (canvasElement: HTMLElement) =>
    findByShadowRole(canvasElement, 'combobox', { name: /^Signing provider/ })

const findPublicKey = (canvasElement: HTMLElement) =>
    findByShadowRole(canvasElement, 'combobox', { name: /^Public key/ })

export const Default: Story = {
    play: async ({ args, canvasElement, userEvent }) => {
        // The party is shown read-only
        const party = await findByShadowRole(canvasElement, 'textbox', {
            name: /^Party ID/,
        })
        await expect(party).toHaveValue('alice::1220abcd')
        await expect(party).toBeDisabled()
        await expect(party).toHaveAttribute('readonly')

        // Nothing can be submitted before a signing provider is chosen
        const submit = await findByShadowRole(canvasElement, 'button', {
            name: 'Edit',
        })
        await expect(submit).toBeDisabled()

        // The signing providers passed in are offered
        await expect(
            await findByShadowRole(canvasElement, 'option', {
                name: 'Participant Node',
            })
        ).toBeEnabled()
        await userEvent.selectOptions(
            await findSigningProvider(canvasElement),
            'fireblocks'
        )
        await expect(args.onSigningProviderChange).toHaveBeenCalledOnce()
        await expect(args.onSigningProviderChange).toHaveBeenCalledWith(
            expect.objectContaining({ signingProviderId: 'fireblocks' })
        )

        // Keys are listed by name
        await userEvent.click(await findPublicKey(canvasElement))
        await expect(
            await findByShadowRole(canvasElement, 'option', { name: 'Key 2' })
        ).toBeInTheDocument()
        await userEvent.click(
            await findByShadowRole(canvasElement, 'option', { name: 'Key 1' })
        )
        await userEvent.click(submit)

        await expect(args.onWalletEdit).toHaveBeenCalledOnce()
        await expect(args.onWalletEdit).toHaveBeenCalledWith(
            expect.objectContaining({
                partyId: 'alice::1220abcd',
                signingProviderId: 'fireblocks',
                publicKey: pk1,
            })
        )
    },
}

export const Prefilled: Story = {
    args: { selectedSigningProvider: 'fireblocks', selectedPublicKey: pk2 },
    play: async ({ args, canvasElement, userEvent }) => {
        await expect(await findSigningProvider(canvasElement)).toHaveValue(
            'fireblocks'
        )
        const publicKey = await findPublicKey(canvasElement)
        await expect(publicKey).toHaveValue('Key 2')

        // The key can be changed, and back again
        await pickKey(userEvent, canvasElement, publicKey, 'Key 1')
        await expect(publicKey).toHaveValue('Key 1')
        await pickKey(userEvent, canvasElement, publicKey, 'Key 2')

        await userEvent.click(
            await findByShadowRole(canvasElement, 'button', { name: 'Edit' })
        )
        await expect(args.onWalletEdit).toHaveBeenCalledOnce()
        await expect(args.onWalletEdit).toHaveBeenCalledWith(
            expect.objectContaining({
                signingProviderId: 'fireblocks',
                publicKey: pk2,
            })
        )
        await expect(args.onSigningProviderChange).not.toHaveBeenCalled()
    },
}

export const ChangingSigningProviderClearsPublicKey: Story = {
    args: { selectedSigningProvider: 'fireblocks', selectedPublicKey: pk1 },
    play: async ({ args, canvasElement, userEvent }) => {
        await expect(await findPublicKey(canvasElement)).toHaveValue('Key 1')

        // The key belongs to the previous signing provider
        await userEvent.selectOptions(
            await findSigningProvider(canvasElement),
            'participant'
        )
        await waitFor(async () =>
            expect(await findPublicKey(canvasElement)).toHaveValue('')
        )
        await expect(args.onSigningProviderChange).toHaveBeenCalledWith(
            expect.objectContaining({ signingProviderId: 'participant' })
        )

        // The browser blocks submitting without a public key
        await userEvent.click(
            await findByShadowRole(canvasElement, 'button', { name: 'Edit' })
        )
        await expect(args.onWalletEdit).not.toHaveBeenCalled()
        await expect(await findPublicKey(canvasElement)).toBeInvalid()
    },
}

export const DisabledSigningProvider: Story = {
    args: {
        disabledSigningProviders: ['participant'],
        selectedSigningProvider: 'participant',
        selectedPublicKey: pk1,
    },
    play: async ({ canvasElement }) => {
        // Listed but not selectable, and a wallet on it can't be submitted as is
        await expect(
            await findByShadowRole(canvasElement, 'option', {
                name: 'Participant Node',
            })
        ).toBeDisabled()
        await expect(
            await findByShadowRole(canvasElement, 'option', {
                name: 'Fireblocks',
            })
        ).toBeEnabled()
        const publicKey = await findPublicKey(canvasElement)
        await expect(publicKey).toHaveAttribute(
            'placeholder',
            'Select different signing provider'
        )
        await expect(publicKey).toHaveValue('')
        await expect(
            await findByShadowRole(canvasElement, 'button', { name: 'Edit' })
        ).toBeDisabled()
    },
}

export const SigningProvidersLoading: Story = {
    args: { signingProvidersLoading: true },
    play: async ({ canvasElement }) => {
        await expect(await findSigningProvider(canvasElement)).toBeDisabled()
        await expect(
            await findByShadowRole(canvasElement, 'option', {
                name: 'Loading signing providers...',
            })
        ).toBeInTheDocument()
        await expect(
            await findByShadowRole(canvasElement, 'button', { name: 'Edit' })
        ).toBeDisabled()
    },
}

export const NoSigningProviders: Story = {
    args: { signingProviders: [] },
    play: async ({ canvasElement }) => {
        await expect(await findSigningProvider(canvasElement)).toBeDisabled()
        await expect(
            await findByShadowRole(canvasElement, 'option', {
                name: 'No signing providers available',
            })
        ).toBeInTheDocument()
        await expect(
            await findByShadowRole(canvasElement, 'button', { name: 'Edit' })
        ).toBeDisabled()
    },
}

export const PublicKeysLoading: Story = {
    args: {
        selectedSigningProvider: 'fireblocks',
        publicKeys: [],
        publicKeysLoading: true,
    },
    play: async ({ canvasElement }) => {
        // The key picker stays usable, but the form can't be submitted yet
        const publicKey = await findPublicKey(canvasElement)
        await expect(publicKey).toBeEnabled()
        await expect(publicKey).toHaveAttribute('placeholder', '')
        await expect(
            await findByShadowRole(canvasElement, 'button', { name: 'Edit' })
        ).toBeDisabled()
    },
}

export const Submitting: Story = {
    args: {
        selectedSigningProvider: 'fireblocks',
        selectedPublicKey: pk1,
        submitting: true,
    },
    play: async ({ canvasElement }) => {
        await expect(await findSigningProvider(canvasElement)).toBeDisabled()
        await expect(await findPublicKey(canvasElement)).toBeDisabled()
        const submit = await findByShadowRole(canvasElement, 'button', {
            name: 'Editing...',
        })
        await expect(submit).toBeDisabled()
        await expect(
            await findByShadowText(
                canvasElement,
                'Editing party, please wait...'
            )
        ).toBeVisible()
    },
}

// The page loads the wallet after the form is shown, then passes its values in
const LoadingContainer = ({
    onWalletEdit,
}: {
    onWalletEdit: ComponentProps<typeof WalletEditForm>['onWalletEdit']
}) => {
    const [wallet, setWallet] = useState<{ provider: string; key: string }>()
    return (
        <>
            <button
                type="button"
                onClick={() => setWallet({ provider: 'fireblocks', key: pk2 })}
            >
                Load wallet
            </button>
            <WalletEditForm
                partyId="alice::1220abcd"
                signingProviders={[
                    { id: 'participant', label: 'Participant Node' },
                    { id: 'fireblocks', label: 'Fireblocks' },
                ]}
                publicKeys={keys}
                selectedSigningProvider={wallet?.provider ?? ''}
                selectedPublicKey={wallet?.key ?? ''}
                {...(onWalletEdit && { onWalletEdit })}
            />
        </>
    )
}

export const FollowsTheSelectionPassedIn: Story = {
    render: (args) => <LoadingContainer onWalletEdit={args.onWalletEdit} />,
    play: async ({ args, canvasElement, userEvent }) => {
        await expect(await findSigningProvider(canvasElement)).toHaveValue('')

        await userEvent.click(
            await findByShadowRole(canvasElement, 'button', {
                name: 'Load wallet',
            })
        )

        // The loaded wallet shows up, and can then be changed by the user
        await waitFor(async () =>
            expect(await findSigningProvider(canvasElement)).toHaveValue(
                'fireblocks'
            )
        )
        const publicKey = await findPublicKey(canvasElement)
        await expect(publicKey).toHaveValue('Key 2')

        await pickKey(userEvent, canvasElement, publicKey, 'Key 1')
        await userEvent.click(
            await findByShadowRole(canvasElement, 'button', { name: 'Edit' })
        )
        await expect(args.onWalletEdit).toHaveBeenCalledOnce()
        await expect(args.onWalletEdit).toHaveBeenCalledWith(
            expect.objectContaining({
                signingProviderId: 'fireblocks',
                publicKey: pk1,
            })
        )
    },
}

export const SearchingKeys: Story = {
    args: { selectedSigningProvider: 'fireblocks' },
    play: async ({ canvasElement, userEvent }) => {
        const publicKey = await findPublicKey(canvasElement)

        await fillField(userEvent, publicKey, 'key 2')
        await expect(
            queryByShadowRole(canvasElement, 'option', { name: 'Key 1' })
        ).not.toBeInTheDocument()
        await userEvent.click(
            await findByShadowRole(canvasElement, 'option', { name: 'Key 2' })
        )
        await expect(publicKey).toHaveValue('Key 2')

        // The public key and fingerprint of the selected key can be copied
        await expect(
            await findByShadowRole(canvasElement, 'button', {
                name: /public key/i,
            })
        ).toBeInTheDocument()
        await expect(
            await findByShadowRole(canvasElement, 'button', {
                name: /fingerprint/i,
            })
        ).toBeInTheDocument()

        // A search that finds nothing says so
        await fillField(userEvent, publicKey, 'no such key')
        await expect(
            await findByShadowText(canvasElement, 'No matching keys')
        ).toBeInTheDocument()
    },
}

export const EnteringAWholePublicKey: Story = {
    args: { selectedSigningProvider: 'fireblocks' },
    play: async ({ canvasElement, userEvent }) => {
        const publicKey = await findPublicKey(canvasElement)

        // As when pasted, the list narrows to the key it identifies
        await fillField(userEvent, publicKey, pk2)
        await expect(
            queryByShadowRole(canvasElement, 'option', { name: 'Key 1' })
        ).not.toBeInTheDocument()

        await userEvent.keyboard('{Enter}')
        await expect(publicKey).toHaveValue('Key 2')
    },
}

export const EnteringAWholeFingerprint: Story = {
    args: { selectedSigningProvider: 'fireblocks' },
    play: async ({ canvasElement, userEvent }) => {
        const publicKey = await findPublicKey(canvasElement)

        await fillField(userEvent, publicKey, await fingerprint(pk1))
        await expect(
            queryByShadowRole(canvasElement, 'option', { name: 'Key 2' })
        ).not.toBeInTheDocument()

        await userEvent.keyboard('{Enter}')
        await expect(publicKey).toHaveValue('Key 1')
    },
}

export const PickingWithTheKeyboard: Story = {
    args: { selectedSigningProvider: 'fireblocks' },
    play: async ({ args, canvasElement, userEvent }) => {
        const publicKey = await findPublicKey(canvasElement)
        publicKey.focus()

        await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}')

        await expect(publicKey).toHaveValue('Key 2')
        // Enter picked the key rather than submitting the form
        await expect(args.onWalletEdit).not.toHaveBeenCalled()
    },
}

export const OpensAtTheSelectedKey: Story = {
    args: { selectedSigningProvider: 'fireblocks', selectedPublicKey: pk2 },
    play: async ({ canvasElement, userEvent }) => {
        const publicKey = await findPublicKey(canvasElement)
        publicKey.focus()

        await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}')

        await expect(publicKey).toHaveValue('Key 3')
    },
}

export const OpeningSelectsTheShownKeyName: Story = {
    args: { selectedSigningProvider: 'fireblocks', selectedPublicKey: pk1 },
    play: async ({ canvasElement, userEvent }) => {
        const publicKey = (await findPublicKey(
            canvasElement
        )) as HTMLInputElement

        await userEvent.click(publicKey)

        // So that typing or pasting replaces it
        await expect(publicKey.selectionStart).toBe(0)
        await expect(publicKey.selectionEnd).toBe('Key 1'.length)
    },
}

export const ClickingInASearchKeepsIt: Story = {
    args: { selectedSigningProvider: 'fireblocks', selectedPublicKey: pk1 },
    play: async ({ canvasElement, userEvent }) => {
        const publicKey = await findPublicKey(canvasElement)
        await fillField(userEvent, publicKey, 'key 2')

        // As when placing the caret to edit the search
        await userEvent.click(publicKey)

        await expect(publicKey).toHaveValue('key 2')
        await expect(
            await findByShadowRole(canvasElement, 'option', { name: 'Key 2' })
        ).toBeVisible()
    },
}

export const OpensAboveNearTheBottom: Story = {
    args: { selectedSigningProvider: 'fireblocks' },
    // Room to scroll the picker to the bottom of the viewport, as it can be
    // in a browser popup
    decorators: (Story) => (
        <>
            <div style={{ height: '100vh' }} />
            <Story />
            <div style={{ height: '100vh' }} />
        </>
    ),
    play: async ({ canvasElement, userEvent }) => {
        const publicKey = await findPublicKey(canvasElement)
        publicKey.scrollIntoView({ block: 'end' })

        await userEvent.click(publicKey)

        const list = await findByShadowRole(canvasElement, 'listbox')
        const listBox = list.getBoundingClientRect()
        await expect(listBox.bottom).toBeLessThanOrEqual(
            publicKey.getBoundingClientRect().top
        )
        await expect(listBox.top).toBeGreaterThanOrEqual(0)
    },
}

export const EscapeKeepsSelectedKey: Story = {
    args: { selectedSigningProvider: 'fireblocks', selectedPublicKey: pk1 },
    play: async ({ args, canvasElement, userEvent }) => {
        const publicKey = await findPublicKey(canvasElement)

        await fillField(userEvent, publicKey, 'key 2')
        await userEvent.keyboard('{Escape}')

        await expect(publicKey).toHaveValue('Key 1')
        await userEvent.click(
            await findByShadowRole(canvasElement, 'button', { name: 'Edit' })
        )
        await expect(args.onWalletEdit).toHaveBeenCalledWith(
            expect.objectContaining({ publicKey: pk1 })
        )
    },
}
