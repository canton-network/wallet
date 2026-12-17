// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { Ops } from '@canton-network/core-provider-ledger'
import {
    getPublicKeyFromPrivate,
    type KeyPair,
    type PrivateKey,
} from '@canton-network/core-signing-scheme'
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
     * Signs the prepared tx hash with the submitting party's key pair.
     * The signing algorithm (Ed25519 or ML-DSA-65) is derived from `keyPair.publicKey`
     *
     * @param keyPair The key pair of the submitting party, as returned by `sdk.keys.generate()`
     * @returns a Signed transaction. Call `execute() on to submit
     */
    sign(keyPair: KeyPair): SignedTransaction
    /**
     * Signs prepared tx hash with Ed25519 private key
     * @deprecated Pass the key pair instead: `sign(keyPair)`. A private key alone does not specify the signing algorithm,
     * so this form always signs with an Ed25519 key and the ledger rejects the transaction of a party with another key, such as ML-DSA-65
     * @param privateKey Ed25519 private key of submitting party
     * @returns  a Signed transaction. Call `execute() on to submit
     */
    sign(privateKey: PrivateKey): SignedTransaction
    sign(key: KeyPair | PrivateKey): SignedTransaction {
        const keyPair: KeyPair =
            typeof key === 'string'
                ? { privateKey: key, publicKey: getPublicKeyFromPrivate(key) }
                : key
        const signedPromise = this.preparedPromise.then(async (response) => ({
            response,
            signature: await signHash(
                response.preparedTransactionHash,
                keyPair
            ),
            publicKey: keyPair.publicKey,
        }))
        return new SignedTransaction(
            this.ctx,
            signedPromise,
            this._execute // pass execute function for online signing workflows
        )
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
