// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * Names and explanations of signing providers for people. The ids stay what
 * the configuration and the API use: only what the UI shows changes.
 */

const LABELS: Record<string, string> = {
    participant: 'Participant node',
    'wallet-kernel': 'Wallet Gateway (test keys only)',
    fireblocks: 'Fireblocks',
    blockdaemon: 'Blockdaemon',
    dfns: 'DFNS',
    securosys: 'Securosys',
    bitgo: 'BitGo',
}

const HINTS: Record<string, string> = {
    participant:
        'Your participant node holds the key and signs for this party.',
    'wallet-kernel':
        'The Wallet Gateway creates the key and stores it in its own database. Use it for development and testing only, never for valuable assets.',
}

const EXTERNAL_HINT = 'Signed by an external signing provider.'

const NO_SELECTION_HINT =
    "Choose who holds this party's key and signs its transactions."

/** The name to show for a signing provider id, or the id itself if it is not known */
export const signingProviderLabel = (providerId: string): string =>
    LABELS[providerId] ?? providerId

/**
 * What choosing a signing provider means for the party, to show under the
 * select. Any provider other than the participant node and the Wallet Gateway
 * is an external one.
 */
export const signingProviderHint = (providerId: string): string =>
    !providerId ? NO_SELECTION_HINT : (HINTS[providerId] ?? EXTERNAL_HINT)
