// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { SigningPayloadKind } from '@canton-network/core-clear-signing-lib'

import { ClearSignError } from '../../errors.ts'
import { verifySignatures } from '../../signature.ts'
import { parseJsonStrict, StrictJsonError } from '../../strict-json.ts'
import type { Describer } from '../describer.ts'
import {
    describePreparedTransaction,
    supportsSchema,
    lenientJson,
} from './describe.ts'
import { DescriptorError, parseDescriptor } from './descriptor.ts'
import { templateKey } from './roots.ts'

const KIND = SigningPayloadKind.CantonPreparedTransaction

/** Describes Canton prepared transactions with descriptors bound to a Daml template. */
export const cantonPreparedTransactionDescriber: Describer = {
    kind: KIND,

    describe(payload, descriptors) {
        if (payload.kind !== KIND) {
            // A registry hands a describer the payloads of its own kind. This guards a caller that
            // does not go through one.
            throw new ClearSignError(
                'UNSUPPORTED_PAYLOAD',
                `payload kind ${JSON.stringify(payload.kind)} is not supported; expected ${JSON.stringify(KIND)}`
            )
        }
        return describePreparedTransaction(payload, descriptors)
    },

    supportsDescriptor: (text) => supportsSchema(lenientJson(text)),

    // The same steps on the same value as describing: the strictly parsed JSON is validated, and its
    // signatures are checked on that JSON, not on the schema's output.
    async checkDescriptor(text) {
        let json: unknown
        let template
        try {
            json = parseJsonStrict(text)
            template =
                parseDescriptor(json).context.preparedTransaction.template
        } catch (err) {
            if (err instanceof StrictJsonError) {
                return { ok: false, problems: [err.message] }
            }
            if (err instanceof DescriptorError) {
                // The message names the problems and says what was invalid.
                return { ok: false, problems: [err.message] }
            }
            throw err
        }
        const verified = await verifySignatures(json)
        if (!verified.ok) return { ok: false, problems: verified.problems }
        return {
            ok: true,
            binding: { kind: KIND, bindingKey: templateKey(template) },
        }
    },
}
