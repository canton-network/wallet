// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { DeploymentModel } from '@canton-network/core-types'

/**
 * Names and explanations of signing providers for people. The ids stay what
 * the configuration and the API use: only what the UI shows changes.
 */

type ProviderText = { label: string; hint?: string }

type ProviderInfo = ProviderText & {
    /** What differs when the provider runs in the browser extension */
    extension?: Partial<ProviderText>
}

const PROVIDERS = {
    participant: {
        label: 'Participant node',
        hint: 'Your participant node holds the key and signs for this party.',
    },
    'wallet-kernel': {
        label: 'Wallet Gateway (development only)',
        hint: 'The Wallet Gateway creates the key and stores it in its own database. Use it for development and testing only, never for valuable assets.',
        extension: {
            label: 'Browser Storage',
            hint: "The key is created in the browser and stored encrypted in the browser's local storage.",
        },
    },
    fireblocks: { label: 'Fireblocks' },
    blockdaemon: { label: 'Blockdaemon' },
    dfns: { label: 'DFNS' },
    securosys: { label: 'Securosys' },
    bitgo: { label: 'BitGo' },
} as const satisfies Record<string, ProviderInfo>

type KnownProviderId = keyof typeof PROVIDERS

const isKnownProvider = (providerId: string): providerId is KnownProviderId =>
    Object.hasOwn(PROVIDERS, providerId)

/** The text to show for a provider in a deployment, if the provider is known */
const providerText = (
    providerId: string,
    deployment: DeploymentModel
): Partial<ProviderText> | undefined => {
    if (!isKnownProvider(providerId)) return undefined
    const info: ProviderInfo = PROVIDERS[providerId]
    return deployment === DeploymentModel.Extension
        ? { ...info, ...info.extension }
        : info
}

const EXTERNAL_HINT = 'Signed by an external signing provider.'

const NO_SELECTION_HINT =
    "Choose who holds this party's key and signs its transactions."

/** The name to show for a signing provider id, or the id itself if it is not known */
export const signingProviderLabel = (
    providerId: string,
    deployment: DeploymentModel = DeploymentModel.Remote
): string => providerText(providerId, deployment)?.label ?? providerId

/**
 * What choosing a signing provider means for the party, to show under the
 * select. Any provider other than the participant node and the Wallet Gateway
 * is an external one.
 */
export const signingProviderHint = (
    providerId: string,
    deployment: DeploymentModel = DeploymentModel.Remote
): string =>
    !providerId
        ? NO_SELECTION_HINT
        : (providerText(providerId, deployment)?.hint ?? EXTERNAL_HINT)
