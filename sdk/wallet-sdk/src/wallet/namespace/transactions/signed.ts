// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { Ops } from '@canton-network/core-provider-ledger'
import type { PublicKey } from '@canton-network/core-signing-scheme'

import type { SDKContext } from '../../init/types/context.ts'
import type { LedgerNamespace } from '../ledger/index.ts'
import type { ExecuteOptions } from '../ledger/types.ts'

export class SignedTransaction {
    constructor(
        private readonly ctx: SDKContext,
        public readonly signedPromise: Promise<{
            response: Ops.PostV2InteractiveSubmissionPrepare['ledgerApi']['result']
            signature: string
            publicKey?: PublicKey //signer's public key, which tells execute() the signing algorithm
        }>,
        private readonly _execute?: LedgerNamespace['execute'] //optional in case of offline signing
    ) {}

    async publicKey() {
        return (await this.signedPromise).publicKey
    }

    async response() {
        return (await this.signedPromise).response
    }

    async signature() {
        return (await this.signedPromise).signature
    }

    execute(options: ExecuteOptions) {
        if (!this._execute) {
            this.ctx.error.throw({
                message:
                    'Cannot call execute() on a SignedTransaction offline. Used sdk.ledger.execute(signed, options) instead.',
                type: 'SDKOperationUnsupported',
            })
        }
        return this._execute(this, options)
    }
}
