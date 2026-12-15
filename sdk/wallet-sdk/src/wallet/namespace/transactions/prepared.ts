// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { Ops } from '@canton-network/core-provider-ledger'
import type { PrivateKey, PublicKey } from '@canton-network/core-signing-scheme'
import { decodePreparedTransaction } from '@canton-network/core-tx-visualizer'

import type { SDKContext } from '../../init/types/context.ts'
import type { LedgerNamespace } from '../ledger/index.ts'
import { signHash } from '../utils/signing.ts'
import { SignedTransaction } from './signed.ts'

export class PreparedTransaction {
    constructor(
        private readonly ctx: SDKContext,
        public readonly preparedPromise: Promise<
            Ops.PostV2InteractiveSubmissionPrepare['ledgerApi']['result']
        >,
        private readonly _execute: LedgerNamespace['execute']
    ) {}

    /**
     *
     * @param privateKey The private key of the submitting party
     * @param options The party's public key. It selects the signing algorithm since the private key alone
     * does not indicate which algorithm. Required for ML-DSA-65 parties. Without it, the transaction is
     * signed with Ed25519
     * @returns A SignedTransaction. Call `execute()` on it to submit.
     *
     * @example
     * await sdk.ledger
     *      .prepare({ partyId, commands })
     *      .sign(keys.privateKey, { publicKey: keys.publicKey })
     *      .execute({partyId})
     */
    sign(
        privateKey: PrivateKey,
        options?: { publicKey?: PublicKey }
    ): SignedTransaction {
        const publicKey = options?.publicKey
        const signedPromise = this.preparedPromise.then(async (response) => ({
            response,
            signature: await signHash(
                response.preparedTransactionHash,
                privateKey,
                publicKey
            ),
        }))
        return new SignedTransaction(
            this.ctx,
            signedPromise,
            this._execute,
            publicKey
        ) // pass execute function for online signing workflows
    }

    async toJSON() {
        return { response: await this.preparedPromise }
    }

    async decode() {
        const preparedTransaction = (await this.preparedPromise)
            .preparedTransaction
        return decodePreparedTransaction(preparedTransaction)
    }
}
