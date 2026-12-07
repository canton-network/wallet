// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { WalletType } from '@canton-network/core-types'
import { describe, expect, it } from 'vitest'

import { signingProviderLabel } from './signing-providers.ts'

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
