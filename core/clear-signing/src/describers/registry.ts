// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { cantonPreparedTransactionDescriber } from './canton-prepared-transaction/index.ts'
import type { Describer, DescriberRegistry } from './describer.ts'

/**
 * A registry of `describers`.
 *
 * @throws Error when two describers have the same kind
 */
export function createDescriberRegistry(
    describers: readonly Describer[]
): DescriberRegistry {
    const byKind = new Map<string, Describer>()
    for (const describer of describers) {
        if (byKind.has(describer.kind)) {
            throw new Error(
                `more than one describer for kind '${describer.kind}'`
            )
        }
        byKind.set(describer.kind, describer)
    }
    return {
        getDescriberByKind: (kind) => byKind.get(kind),
        getDescriberForDescriptor: (descriptorText) =>
            [...byKind.values()].find((d) =>
                d.supportsDescriptor(descriptorText)
            ),
    }
}

/** The describers this package implements. */
export const defaultDescriberRegistry: DescriberRegistry =
    createDescriberRegistry([cantonPreparedTransactionDescriber])
