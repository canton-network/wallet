// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { PrivateKey, PublicKey } from '@canton-network/core-signing-scheme'

import type { SDKContext } from '../../../sdk.ts'
import { signHash } from '../../utils/signing.ts'
import { SignedPartyCreationService } from './signed.ts'
import type { GenerateTransactionResponse } from './types.ts'
import type { CreatePartyOptions } from './types.ts'

/**
 * Represents a prepared (but unsigned) party creation transaction.
 * The actual topology transaction is generated asynchronously but not yet signed.
 */
export class PreparedPartyCreationService {
    constructor(
        private readonly ctx: SDKContext,
        private readonly partyCreationPromise: Promise<GenerateTransactionResponse>,
        private readonly createPartyOptions: CreatePartyOptions | undefined,
        private readonly publicKey: PublicKey
    ) {}

    /**
     * Signs the prepared party creation with the private key.
     * @param privateKey - The private key used to sign the topology transaction
     * @returns SignedPartyCreation builder for chaining execute()
     */
    public sign(privateKey: PrivateKey) {
        const signedPartyPromise = this.partyCreationPromise.then(
            async (transactionResponse) => ({
                party: transactionResponse,
                signature: await signHash(transactionResponse.multiHash, {
                    publicKey: this.publicKey,
                    privateKey,
                }),
            })
        )
        this.ctx.logger.debug('Signed party successfully.')
        return new SignedPartyCreationService(
            this.ctx,
            signedPartyPromise,
            this.createPartyOptions,
            this.publicKey,
            privateKey
        )
    }

    /**
     * Executes party creation using a pre-computed signature (for offline signing workflows).
     * @param signature - The cryptographic signature for the party creation transaction
     * @param options - Optional execution flags (expectHeavyLoad for timeout handling, grantUserRights to add user permissions)
     * @returns The confirmed GenerateTransactionResponse containing party details
     */
    public async execute(
        signature: string,
        options?: Parameters<SignedPartyCreationService['execute']>[0]
    ) {
        const signedPartyPromise = this.partyCreationPromise.then((party) => ({
            party,
            signature,
        }))

        const signedParty = new SignedPartyCreationService(
            this.ctx,
            signedPartyPromise,
            this.createPartyOptions,
            this.publicKey
        )

        return await signedParty.execute(options)
    }

    public async topology() {
        return await this.partyCreationPromise
    }
}
