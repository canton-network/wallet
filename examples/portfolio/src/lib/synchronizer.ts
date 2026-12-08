// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { SynchronizerSelector } from '@canton-network/wallet-sdk'

const GLOBAL_SYNCHRONIZER_ALIASES = ['global', 'global-domain']

/**
 * `synchronizerId` selector for `SDK.create`. The SDK refuses to guess when the
 * participant is connected to several synchronizers (LocalNet also runs an
 * app-synchronizer), and this dApp always trades on the global one.
 */
export const globalSynchronizer: SynchronizerSelector = (synchronizers) => {
    const match = synchronizers.find((s) =>
        GLOBAL_SYNCHRONIZER_ALIASES.includes(s.synchronizerAlias)
    )
    if (!match) {
        throw new Error(
            `No synchronizer with alias ${GLOBAL_SYNCHRONIZER_ALIASES.join('/')} among: ${synchronizers
                .map((s) => s.synchronizerAlias)
                .join(', ')}`
        )
    }
    return match.synchronizerId
}
