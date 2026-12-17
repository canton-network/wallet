// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    type GenerateTransactionResponse,
    LedgerClient,
} from '@canton-network/core-ledger-client'
import {
    cantonSigningSpecs,
    fingerprint,
    signingAlgorithmOf,
    type SigningAlgorithm,
} from '@canton-network/core-signing-scheme'
import type { AccessTokenProvider } from '@canton-network/core-wallet-auth'

export type AllocatedParty = {
    partyId: string
    hint: string
    namespace: string
}

type SigningCbFn = (hash: string) => Promise<string>

/**
 * This service provides an abstraction for Canton party allocation that seamlessly handles both internal and external parties.
 */
export class PartyAllocationService {
    private ledgerClient: LedgerClient
    private synchronizerId: string | undefined

    constructor({
        synchronizerId,
        accessTokenProvider,
        httpLedgerUrl,
    }: {
        synchronizerId?: string
        accessTokenProvider: AccessTokenProvider
        httpLedgerUrl: string
    }) {
        this.synchronizerId = synchronizerId
        this.ledgerClient = new LedgerClient({
            baseUrl: new URL(httpLedgerUrl),
            accessTokenProvider,
        })
    }

    /**
     * Allocates an internal participant party.
     * @param hint A hint for the party ID.
     */
    async allocateParty(hint: string): Promise<AllocatedParty>

    /**
     * Allocates an externally signed party.
     * @param hint A hint for the party ID.
     * @param publicKey The public key of the party.
     * @param signingCallback A callback function that asynchronously signs the onboarding request hash.
     */
    async allocateParty(
        hint: string,
        publicKey: string,
        signingCallback: SigningCbFn
    ): Promise<AllocatedParty>

    async allocateParty(
        hint: string,
        publicKey?: string,
        signingCallback?: SigningCbFn
    ): Promise<AllocatedParty> {
        if (publicKey !== undefined && signingCallback !== undefined) {
            return this.allocateExternalParty(hint, publicKey, signingCallback)
        }
        return this.allocateInternalParty(hint)
    }

    /**
     * Allocates an internal participant party and grants a user rights to it.
     * @param userId The ID of the user.
     * @param hint A hint for the party ID.
     */
    async allocatePartyAndGrantRights(
        userId: string,
        hint: string
    ): Promise<AllocatedParty>

    /**
     * Allocates an externally signed party and grants a user rights to it.
     * @param userId The ID of the user.
     * @param hint A hint for the party ID.
     * @param publicKey The public key of the party.
     * @param signingCallback A callback function that asynchronously signs the onboarding request hash.
     */
    async allocatePartyAndGrantRights(
        userId: string,
        hint: string,
        publicKey: string,
        signingCallback: SigningCbFn
    ): Promise<AllocatedParty>

    async allocatePartyAndGrantRights(
        userId: string,
        hint: string,
        publicKey?: string,
        signingCallback?: SigningCbFn
    ): Promise<AllocatedParty> {
        if (publicKey !== undefined && signingCallback !== undefined) {
            const party = await this.allocateExternalParty(
                hint,
                publicKey,
                signingCallback
            )
            await this.grantUserRights(userId, party.partyId)
            return party
        }
        return this.allocateInternalParty(hint, userId)
    }

    /**
     * Grants a user rights to act as a party.
     * @param userId The ID of the user.
     * @param partyId The ID of the party.
     */
    async grantUserRights(userId: string, partyId: string): Promise<void> {
        await this.ledgerClient.waitForPartyAndGrantUserRights(userId, partyId)
    }

    /**
     * Returns Canton's fingerprint of a public key, which also names the
     * namespace of a party the key owns.
     * @param publicKey The public key of the user (base64, SPKI or raw Ed25519).
     */
    createFingerprintFromKey(publicKey: string): Promise<string> {
        return fingerprint(publicKey)
    }

    /**
     * Generate topology transactions
     * @param hint A hint for the party ID.
     * @param publicKey The public key of the user.
     */
    async generateTopologyTransactions(
        hint: string,
        publicKey: string
    ): Promise<GenerateTransactionResponse>

    async generateTopologyTransactions(
        hint: string,
        publicKey: string
    ): Promise<GenerateTransactionResponse> {
        const synchronizerId =
            this.synchronizerId ?? (await this.ledgerClient.getSynchronizerId())
        return this.ledgerClient.generateTopology(
            synchronizerId,
            publicKey,
            hint
        )
    }

    /**
     * Allocates a party using topology transactions signed by an existing wallet.
     * @param namespace The namespace of the wallet.
     * @param publicKey The public key of the wallet, which tells the signing algorithm of the signature.
     * @param transactions The topology transactions.
     * @param signature A transaction signature from the signing provider.
     */
    async allocatePartyWithExistingWallet(
        namespace: string,
        publicKey: string,
        transactions: string[],
        signature: string
    ): Promise<string>

    async allocatePartyWithExistingWallet(
        namespace: string,
        publicKey: string,
        transactions: string[],
        signature: string
    ): Promise<string> {
        return this.submitExternalParty(
            namespace,
            transactions,
            signature,
            signingAlgorithmOf(publicKey)
        )
    }

    /**
     * Allocates a party using topology transactions signed by an existing
     * wallet and grants user rights to it.
     * @param namespace The namespace of the wallet.
     * @param publicKey The public key of the wallet, which tells the signing algorithm of the signature.
     * @param transactions The topology transactions.
     * @param signature A transaction signature from the signing provider.
     * @param userId The ID of the user.
     */
    async allocatePartyWithExistingWalletAndGrantRights(
        namespace: string,
        publicKey: string,
        transactions: string[],
        signature: string,
        userId: string
    ): Promise<string> {
        const partyId = await this.allocatePartyWithExistingWallet(
            namespace,
            publicKey,
            transactions,
            signature
        )
        await this.grantUserRights(userId, partyId)
        return partyId
    }

    /**
     * @param hint A hint for the party ID.
     * @param userId If set, the participant grants this user act-as rights as part of the allocation.
     */
    private async allocateInternalParty(
        hint: string,
        userId?: string
    ): Promise<AllocatedParty> {
        const { participantId } = await this.ledgerClient.getWithRetry(
            '/v2/parties/participant-id'
        )
        // Extract the namespace part from participantId
        // Format is hint::namespace
        const [, namespace] = participantId.split('::')
        if (!namespace) {
            throw new Error(
                `Invalid participantId format: expected "hint::namespace", got "${participantId}"`
            )
        }

        const res = await this.ledgerClient.postWithRetry('/v2/parties', {
            partyIdHint: hint,
            identityProviderId: '',
            synchronizerId:
                this.synchronizerId ??
                (await this.ledgerClient.getSynchronizerId()),
            ...(userId && { userId }),
        })

        if (!res.partyDetails?.party) {
            throw new Error('Failed to allocate party')
        }
        return { hint, namespace, partyId: res.partyDetails.party }
    }

    private async allocateExternalParty(
        hint: string,
        publicKey: string,
        signingCallback: SigningCbFn
    ): Promise<AllocatedParty> {
        // throws for an unsupported key before asking the signer for anything
        const algorithm = signingAlgorithmOf(publicKey)
        const namespace = await this.createFingerprintFromKey(publicKey)

        const transactions = await this.generateTopologyTransactions(
            hint,
            publicKey
        )

        const signature = await signingCallback(transactions.multiHash)

        const partyId = await this.submitExternalParty(
            namespace,
            transactions.topologyTransactions!,
            signature,
            algorithm
        )

        return { hint, partyId, namespace }
    }

    /** Submits signed topology transactions, labeling the signature with the spec of its algorithm. */
    private async submitExternalParty(
        namespace: string,
        transactions: string[],
        signature: string,
        algorithm: SigningAlgorithm
    ): Promise<string> {
        const synchronizerId =
            this.synchronizerId ?? (await this.ledgerClient.getSynchronizerId())
        const { signatureFormat, signingAlgorithmSpec } =
            cantonSigningSpecs[algorithm]
        const res = await this.ledgerClient.allocateExternalParty(
            synchronizerId,
            transactions.map((transaction) => ({ transaction })),
            [
                {
                    format: signatureFormat,
                    signature,
                    signedBy: namespace,
                    signingAlgorithmSpec,
                },
            ]
        )

        return res.partyId
    }
}
