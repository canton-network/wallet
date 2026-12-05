// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { WalletType } from '@canton-network/core-types'
import { TextField } from '@mui/material'

import {
    signingProviderHint,
    signingProviderLabel,
} from '../../signing-providers.ts'

interface SigningProviderSelectProps {
    /** The signing provider ids to choose from. `undefined` while they are loading, which disables the select */
    signingProviders?: string[] | undefined
    /** The selected signing provider id, or '' when none is selected */
    value: string
    onChange: (signingProviderId: string) => void
    /** Disables the select, e.g. while submitting @default false */
    disabled?: boolean
    /** Providers that are listed but can't be chosen */
    disabledProviders?: string[]
    /** Where the wallet runs, which changes how some providers are described @default WalletType.Remote */
    walletType?: WalletType
}

/** The signing provider field shared by the wallet create and edit forms */
export const SigningProviderSelect = ({
    signingProviders,
    value,
    onChange,
    disabled = false,
    disabledProviders = [],
    walletType = WalletType.Remote,
}: SigningProviderSelectProps) => {
    const loading = signingProviders === undefined
    const hasNoProviders = signingProviders?.length === 0

    return (
        <TextField
            // The id the e2e helpers and the Lit form used
            id="signing-provider-id"
            select
            label="Signing provider"
            required
            fullWidth
            value={value}
            helperText={signingProviderHint(value, walletType)}
            disabled={disabled || loading || hasNoProviders}
            onChange={(e) => onChange(e.target.value)}
            // A native select: it is what screen readers and e2e tests expect
            slotProps={{
                select: { native: true },
                inputLabel: { shrink: true },
            }}
        >
            <option value="" disabled>
                {loading
                    ? 'Loading signing providers...'
                    : hasNoProviders
                      ? 'No signing providers available'
                      : 'Select signing provider'}
            </option>
            {signingProviders?.map((providerId) => (
                <option
                    key={providerId}
                    value={providerId}
                    disabled={disabledProviders.includes(providerId)}
                >
                    {signingProviderLabel(providerId, walletType)}
                </option>
            ))}
        </TextField>
    )
}
