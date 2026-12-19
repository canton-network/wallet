// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { WalletType } from '@canton-network/core-types'
import { describe, expect, it } from 'vitest'

import {
    signingProviderDocsUrl,
    signingProviderLabel,
} from './signing-providers.ts'

const providers = [
    { id: 'participant', label: 'Participant Node' },
    { id: 'wallet-kernel', label: 'Wallet Gateway (development only)' },
    { id: 'bitgo', label: 'BitGo' },
]

describe('signingProviderLabel', () => {
    it('shows the name passed in for the provider', () => {
        expect(
            signingProviderLabel('participant', WalletType.Remote, providers)
        ).toBe('Participant Node')
        expect(
            signingProviderLabel('bitgo', WalletType.Remote, providers)
        ).toBe('BitGo')
    })

    it('prefers the name the UI sets for a provider', () => {
        expect(
            signingProviderLabel(
                'wallet-kernel',
                WalletType.Extension,
                providers
            )
        ).toBe('Browser Storage')
        expect(
            signingProviderLabel('wallet-kernel', WalletType.Remote, providers)
        ).toBe('Wallet Gateway (development only)')
    })

    it('falls back to the id for providers without a name', () => {
        expect(
            signingProviderLabel('custom-hsm', WalletType.Remote, providers)
        ).toBe('custom-hsm')
        expect(signingProviderLabel('bitgo', WalletType.Remote)).toBe('bitgo')
    })
})

describe('signingProviderDocsUrl', () => {
    it('links to the section of the provider', () => {
        expect(signingProviderDocsUrl('bitgo', WalletType.Remote)).toMatch(
            /\/signing-providers#bitgo$/
        )
        expect(
            signingProviderDocsUrl('wallet-kernel', WalletType.Remote)
        ).toMatch(/\/signing-providers#internal$/)
    })

    it('links to the page for providers without a section', () => {
        expect(signingProviderDocsUrl('custom-hsm', WalletType.Remote)).toMatch(
            /\/signing-providers$/
        )
    })

    it('has no docs for the extension', () => {
        expect(
            signingProviderDocsUrl('wallet-kernel', WalletType.Extension)
        ).toBeUndefined()
    })
})
