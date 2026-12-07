// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * The wallet SDK's default synchronizer, for a participant connected to
 * several (LocalNet's are): `global`, else the first, as
 * LedgerClient.getSynchronizerId() picks. Without a default the SDK throws.
 */
export const preferGlobalSynchronizer = (
    synchronizers: readonly {
        synchronizerId: string
        synchronizerAlias: string
    }[]
): string =>
    (
        synchronizers.find((s) => s.synchronizerAlias === 'global') ??
        synchronizers[0]!
    ).synchronizerId
