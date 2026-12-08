// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { PreapprovalKind } from './amulet-client.ts'
import type {
    RegistryInstrument,
    RegistryInstrumentsByAdmin,
} from './registry-instrument.ts'
import { normalizeRegistryUrl } from './registry-url.ts'

const AMULET_INSTRUMENT_ID = 'Amulet'

export interface PreapprovalRow {
    key: string
    kind: PreapprovalKind
    registryPartyId: string
    registryUrl: string
    instrument: RegistryInstrument
}

/**
 * A row's identity: the registry that lists it, normalised, then the
 * instrument. Throws on an invalid registry URL.
 */
export const preapprovalKey = (
    registryUrl: string,
    registryPartyId: string,
    instrumentId: string
) => `${normalizeRegistryUrl(registryUrl)}#${registryPartyId}:${instrumentId}`

/**
 * Amulet only when it comes from the network's Amulet registry: another
 * registry can list an instrument with the same id.
 */
export function preapprovalKind(
    instrument: { id: string; registryUrl: string },
    amuletRegistryUrl: string | null | undefined
): PreapprovalKind {
    return amuletRegistryUrl &&
        instrument.id === AMULET_INSTRUMENT_ID &&
        normalizeRegistryUrl(instrument.registryUrl) ===
            normalizeRegistryUrl(amuletRegistryUrl)
        ? 'amulet'
        : 'utility'
}

/** Whether `instrument` looks like Amulet, whichever registry lists it. */
export const isAmuletId = (instrument: { id: string }) =>
    instrument.id === AMULET_INSTRUMENT_ID

export const formatInstrumentName = (
    instrument: Pick<RegistryInstrument, 'id' | 'name' | 'symbol'>
) => {
    const name = instrument.name || instrument.id
    return instrument.symbol ? `${name} (${instrument.symbol})` : name
}

/** A row per instrument of each registry, by name. */
export function preapprovalRows(
    instruments: RegistryInstrumentsByAdmin,
    amuletRegistryUrl: string | null | undefined
): PreapprovalRow[] {
    return Array.from(instruments.values())
        .flat()
        .map((instrument): PreapprovalRow => ({
            key: preapprovalKey(
                instrument.registryUrl,
                instrument.admin,
                instrument.id
            ),
            kind: preapprovalKind(instrument, amuletRegistryUrl),
            registryPartyId: instrument.admin,
            registryUrl: instrument.registryUrl,
            instrument,
        }))
        .sort((left, right) =>
            formatInstrumentName(left.instrument).localeCompare(
                formatInstrumentName(right.instrument)
            )
        )
}
