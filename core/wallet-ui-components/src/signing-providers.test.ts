// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { WalletType } from '@canton-network/core-types'
import { describe, expect, it } from 'vitest'

import { signingProviderLabel } from './signing-providers.ts'

describe('signingProviderLabel', () => {
    it('names known providers for people', () => {
        expect(signingProviderLabel('participant', WalletType.Remote)).toBe(
            'Participant node'
        )
        expect(signingProviderLabel('wallet-kernel', WalletType.Remote)).toBe(
            'Wallet Gateway (development only)'
        )
        expect(signingProviderLabel('bitgo', WalletType.Remote)).toBe('BitGo')
    })

    it('calls the wallet-kernel provider Browser Storage in the extension', () => {
        expect(
            signingProviderLabel('wallet-kernel', WalletType.Extension)
        ).toBe('Browser Storage')
        expect(signingProviderLabel('wallet-kernel', WalletType.Remote)).toBe(
            'Wallet Gateway (development only)'
        )
        expect(signingProviderLabel('bitgo', WalletType.Extension)).toBe(
            'BitGo'
        )
    })

    it('falls back to the id for unknown providers', () => {
        expect(signingProviderLabel('custom-hsm', WalletType.Remote)).toBe(
            'custom-hsm'
        )
    })
})
