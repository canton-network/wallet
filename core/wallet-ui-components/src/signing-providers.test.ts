// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { DeploymentModel } from '@canton-network/core-types'
import { describe, expect, it } from 'vitest'

import { signingProviderLabel } from './signing-providers.ts'

describe('signingProviderLabel', () => {
    it('names known providers for people', () => {
        expect(signingProviderLabel('participant')).toBe('Participant node')
        expect(signingProviderLabel('wallet-kernel')).toBe(
            'Wallet Gateway (development only)'
        )
        expect(signingProviderLabel('bitgo')).toBe('BitGo')
    })

    it('calls the wallet-kernel provider Browser Storage in the extension', () => {
        expect(
            signingProviderLabel('wallet-kernel', DeploymentModel.Extension)
        ).toBe('Browser Storage')
        expect(
            signingProviderLabel('wallet-kernel', DeploymentModel.Remote)
        ).toBe('Wallet Gateway (development only)')
        expect(signingProviderLabel('bitgo', DeploymentModel.Extension)).toBe(
            'BitGo'
        )
    })

    it('falls back to the id for unknown providers', () => {
        expect(signingProviderLabel('custom-hsm')).toBe('custom-hsm')
    })
})
