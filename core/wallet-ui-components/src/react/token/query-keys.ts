// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

const token = ['token'] as const

export const tokenQueryKeys = {
    all: token,

    holdings: {
        all: [...token, 'holdings'] as const,
        forParty: (partyId: string | undefined) =>
            [...token, 'holdings', partyId] as const,
    },

    // Both versions under the party, so one invalidation refreshes both.
    pendingTransfers: {
        all: [...token, 'pendingTransfers'] as const,
        forParty: (partyId: string | undefined) =>
            [...token, 'pendingTransfers', partyId] as const,
        forVersion: (partyId: string | undefined, version: 'v1' | 'v2') =>
            [...token, 'pendingTransfers', partyId, version] as const,
    },

    // Each kind under the party, so one invalidation refreshes them all.
    allocations: {
        all: [...token, 'allocations'] as const,
        forParty: (partyId: string | undefined) =>
            [...token, 'allocations', partyId] as const,
        forKind: (
            partyId: string | undefined,
            kind: 'v1Requests' | 'v1Allocations'
        ) => [...token, 'allocations', partyId, kind] as const,
    },

    history: {
        all: [...token, 'history'] as const,
        forParty: (partyId: string | undefined) =>
            [...token, 'history', partyId] as const,
    },

    amulet: {
        all: [...token, 'amulet'] as const,
        registryUrl: () => [...token, 'amulet', 'registryUrl'] as const,
        isDevNet: () => [...token, 'amulet', 'isDevNet'] as const,
        // The rows in the key, so that a changed inventory reads again.
        preapprovals: {
            forParty: (partyId: string | undefined) =>
                [...token, 'amulet', 'preapprovals', partyId] as const,
            forRows: (partyId: string | undefined, rowKeys: string) =>
                [...token, 'amulet', 'preapprovals', partyId, rowKeys] as const,
        },
        /** The mutation key of a party's preapproval toggles. */
        toggle: (partyId: string | undefined) =>
            [...token, 'amulet', 'toggle', partyId] as const,
    },
}
