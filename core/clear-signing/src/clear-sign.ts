// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type {
    ClearSigner,
    ClearSigningResult,
    ClearSignRequest,
} from '@canton-network/core-clear-signing-lib'

import type { DescriberRegistry } from './describers/describer.ts'
import { defaultDescriberRegistry } from './describers/registry.ts'
import { ClearSignError } from './errors.ts'

/**
 * Describes what `request.payload` asks the user to sign, with the describer that `registry` holds
 * for the payload's kind. What a description is bound to, and how far it can be trusted, is the
 * describer's business.
 *
 * @throws ClearSignError `UNSUPPORTED_PAYLOAD` when no describer supports the payload's kind, and
 * whatever the describer throws
 */
export async function clearSign(
    { payload, descriptors }: ClearSignRequest,
    registry: DescriberRegistry = defaultDescriberRegistry
): Promise<ClearSigningResult> {
    // Checked at run time too: a JavaScript caller, or a newer interface, can pass another kind.
    const kind: unknown = (payload as { kind?: unknown } | undefined)?.kind
    const describer =
        typeof kind === 'string' ? registry.getDescriberByKind(kind) : undefined
    if (!describer) {
        throw new ClearSignError(
            'UNSUPPORTED_PAYLOAD',
            `payload kind ${JSON.stringify(kind)} is not supported`
        )
    }
    return describer.describe(payload, descriptors)
}

/** A clear signer that describes with the describers of `registry`. */
export function createClearSigner(registry: DescriberRegistry): ClearSigner {
    return { clearSign: (request) => clearSign(request, registry) }
}

/** The implementation of the clear-signing interface, over {@link defaultDescriberRegistry}. */
export const clearSigner: ClearSigner = createClearSigner(
    defaultDescriberRegistry
)
