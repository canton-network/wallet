// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { WalletType } from '@canton-network/core-types'
import type { SigningAlgorithm } from '@canton-network/core-wallet-user-rpc-client'

import { DOCS_PAGES } from './docs-pages.ts'
import { type DocsAnchor, docsUrl } from './docs.ts'

/**
 * Names and explanations of signing providers for people. The ids stay what
 * the configuration and the API use: only what the UI shows changes.
 *
 * The names of providers are supplied by the consumer of the components, with
 * the providers themselves. What is listed here takes precedence, so the UI can still name
 * a provider differently, and it is the only place for the hints.
 */

/**
 * A signing provider to choose from, with the name to show for it and the
 * signing algorithms of the keys it can create, when there is a choice
 */
export type SigningProviderOption = {
    id: string
    label: string
    signingAlgorithms?: ReadonlyArray<SigningAlgorithm> | undefined
}

const SIGNING_ALGORITHM_LABELS: Record<SigningAlgorithm, string> = {
    ed25519: 'Ed25519',
    'ml-dsa-65': 'ML-DSA-65 (post-quantum)',
}

/** The name to show for a signing algorithm */
export const signingAlgorithmLabel = (algorithm: SigningAlgorithm): string =>
    SIGNING_ALGORITHM_LABELS[algorithm] ?? algorithm

type ProviderText = { label: string; hint?: string }

type ProviderInfo = Partial<ProviderText> & {
    /** What differs when the provider runs in the browser extension */
    extension?: Partial<ProviderText>
}

const PROVIDERS = {
    participant: {
        hint: 'Your participant node holds the key and signs for this party.',
    },
    'wallet-kernel': {
        hint: 'The Wallet Gateway creates the key and stores it in its own database. Use it for development and testing only, never for valuable assets.',
        extension: {
            label: 'Browser Storage',
            hint: "The key is created in the browser and stored encrypted in the browser's local storage.",
        },
    },
} as const satisfies Record<string, ProviderInfo>

type KnownProviderId = keyof typeof PROVIDERS

const isKnownProvider = (providerId: string): providerId is KnownProviderId =>
    Object.hasOwn(PROVIDERS, providerId)

/** The text to show for a provider for a wallet type, if the provider is known */
const providerText = (
    providerId: string,
    walletType: WalletType
): Partial<ProviderText> | undefined => {
    if (!isKnownProvider(providerId)) return undefined
    const info: ProviderInfo = PROVIDERS[providerId]
    return walletType === WalletType.Extension
        ? { ...info, ...info.extension }
        : info
}

const EXTERNAL_HINT = 'Signed by an external signing provider.'

const NO_SELECTION_HINT =
    "Choose who holds this party's key and signs its transactions."

/**
 * The name to show for a signing provider id: the one the UI sets for it, else
 * the one the consumer passes in with the provider, else the id itself
 */
export const signingProviderLabel = (
    providerId: string,
    walletType: WalletType,
    providers: ReadonlyArray<SigningProviderOption> = []
): string =>
    providerText(providerId, walletType)?.label ??
    providers.find((provider) => provider.id === providerId)?.label ??
    providerId

/**
 * What choosing a signing provider means for the party, to show under the
 * select. Any provider other than the participant node and the Wallet Gateway
 * is an external one.
 */
export const signingProviderHint = (
    providerId: string,
    walletType: WalletType
): string =>
    !providerId
        ? NO_SELECTION_HINT
        : (providerText(providerId, walletType)?.hint ?? EXTERNAL_HINT)

const DOCS = 'docs/wallet-gateway/operate/signing-providers.mdx'

type DocsSection = DocsAnchor<typeof DOCS>

const isDocsSection = (id: string): id is DocsSection =>
    (DOCS_PAGES[DOCS] as ReadonlyArray<string>).includes(id)

/**
 * The docs of a signing provider: its section, where the id names one, else
 * the page about all of them. The Wallet Gateway docs don't describe the
 * extension, so there are none for it.
 */
export const signingProviderDocsUrl = (
    providerId: string,
    walletType: WalletType
): string | undefined => {
    if (walletType === WalletType.Extension) return undefined
    if (providerId === 'wallet-kernel') return docsUrl(DOCS, 'internal')
    return docsUrl(DOCS, isDocsSection(providerId) ? providerId : undefined)
}
