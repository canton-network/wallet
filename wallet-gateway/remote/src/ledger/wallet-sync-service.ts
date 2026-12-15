// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    type LedgerClient,
    defaultRetryableOptions,
    isJsCantonError,
} from '@canton-network/core-ledger-client'
import {
    type SigningDriverInterface,
    SigningProvider,
} from '@canton-network/core-signing-lib'
import { WALLET_DISABLED_REASON } from '@canton-network/core-types'
import type { AuthContext } from '@canton-network/core-wallet-auth'
import {
    canUserUseSelfIssuedAuth,
    getSigningController,
} from '@canton-network/core-wallet-services'
import {
    type Store,
    type Wallet,
    PartyLevelRight,
    UserLevelRight,
} from '@canton-network/core-wallet-store'
import type { Logger } from 'pino'

import type { SyncWalletsResult } from '../user-api/rpc-gen/typings.ts'
import type { PartyAllocationService } from './party-allocation-service.ts'

type ProviderKey = { id: string; publicKey: string; fingerprint: string }
/** Maps provider IDs to their corresponding provider keys */
type ProviderKeyCache = Map<string, Promise<ProviderKey[]>>

type RightsSnapshot = {
    rightsByParty: Map<string, PartyLevelRight[]>
    rightsByUser: Map<string, Set<UserLevelRight>>
}

type ReconciliationPlan = {
    newParties: string[] //parties that user has rights to without row (insert)
    walletsToRestore: Wallet[] // rows = initialized, enabled, and party has rights again
    walletsWithoutParty: Wallet[] //usable rows whose party doesnt have rights, set to init or disabled
    unmatchedWallets: Wallet[] // rows disabled bc no signing provider had their key (retried every sync)
}

export class WalletSyncService {
    constructor(
        private store: Store,
        private ledgerClient: LedgerClient,
        private authContext: AuthContext,
        private logger: Logger,
        private signingDrivers: Partial<
            Record<SigningProvider, SigningDriverInterface>
        > = {},
        private partyAllocator?: PartyAllocationService
    ) {}

    private static readonly EMPTY_RIGHTS: PartyLevelRight[] = []

    private sameRights(
        left?: PartyLevelRight[],
        right: PartyLevelRight[] = WalletSyncService.EMPTY_RIGHTS
    ): boolean {
        const leftSet = new Set(left ?? WalletSyncService.EMPTY_RIGHTS)
        const rightSet = new Set(right)
        if (leftSet.size !== rightSet.size) return false
        return [...leftSet].every((item) => rightSet.has(item))
    }

    async run(timeoutMs: number): Promise<void> {
        this.logger.info(
            `Starting wallet sync service with ${timeoutMs}ms interval`
        )
        while (true) {
            await this.syncWallets()
            await new Promise((res) => setTimeout(res, timeoutMs))
        }
    }

    private async getParticipantNamespace(): Promise<string> {
        const { participantId } = await this.ledgerClient.getWithRetry(
            '/v2/parties/participant-id',
            defaultRetryableOptions
        )
        // Extract the namespace part from participantId
        // Format is hint::namespace
        const [, extractedNamespace] = participantId.split('::')
        if (!extractedNamespace)
            throw new Error(
                `Invalid participantId format: expected "hint::namespace", got "${participantId}"`
            )
        return extractedNamespace
    }

    // Fetches a provider's keys and their fingerprints. Errors are logged and yield no keys.
    private async loadProviderKeys(
        providerId: string,
        driver: SigningDriverInterface
    ): Promise<ProviderKey[]> {
        const partyAllocator = this.requirePartyAllocator()
        try {
            const controller = getSigningController(driver, this.authContext)
            const result = await controller.getKeys()

            // In case of error getKeys resolve Promise but with error object
            if ('error' in result) {
                this.logger.warn(
                    {
                        providerId,
                        error: result.error,
                        error_description: result.error_description,
                    },
                    'Failed to get keys from signing provider'
                )
                return []
            }

            const keys = await Promise.all(
                (result.keys ?? []).map(async (key) => {
                    const normalizedKey =
                        partyAllocator.normalizePublicKeyToBase64(key.publicKey)
                    if (!normalizedKey) return undefined
                    try {
                        return {
                            id: key.id,
                            publicKey: key.publicKey,
                            fingerprint:
                                await partyAllocator.createFingerprintFromKey(
                                    normalizedKey
                                ),
                        }
                    } catch (err) {
                        this.logger.warn(
                            { err, providerId, keyId: key.id },
                            'Skipping a signing provider key that cannot be fingerprinted'
                        )
                        return undefined
                    }
                })
            )
            return keys.filter((key) => key !== undefined)
        } catch (err) {
            this.logger.error(
                { err, providerId },
                'Error getting keys from signing provider'
            )
            return []
        }
    }

    // Protected for tests
    // Pass the same keyCache for every party in a sync, so each provider is asked for its keys once.
    protected async resolveSigningProvider(
        partyNamespace: string,
        participantNamespace: string,
        keyCache: ProviderKeyCache = new Map()
    ): Promise<
        | {
              signingProviderId: SigningProvider.PARTICIPANT
              matched: boolean
          }
        | {
              signingProviderId: Exclude<
                  SigningProvider,
                  SigningProvider.PARTICIPANT
              >
              publicKey: string
              matched: boolean
          }
    > {
        try {
            if (
                participantNamespace &&
                partyNamespace === participantNamespace
            ) {
                return {
                    signingProviderId: SigningProvider.PARTICIPANT,
                    matched: true,
                }
            }

            // Get keys from signing providers try to match
            for (const [providerId, driver] of Object.entries(
                this.signingDrivers
            )) {
                if (!driver) continue

                // Participant already handled above
                if (providerId === SigningProvider.PARTICIPANT) {
                    continue
                }

                const cachedKeys =
                    keyCache.get(providerId) ??
                    this.loadProviderKeys(providerId, driver)
                keyCache.set(providerId, cachedKeys)
                const keys = await cachedKeys

                const key = keys.find(
                    (key) => key.fingerprint === partyNamespace
                )
                if (key) {
                    this.logger.info(
                        {
                            namespace: partyNamespace,
                            providerId,
                            keyId: key.id,
                            publicKey: key.publicKey,
                        },
                        'Matched namespace with signing provider'
                    )
                    return {
                        signingProviderId: providerId as SigningProvider,
                        publicKey: key.publicKey,
                        matched: true,
                    }
                }
            }

            // No match found - use participant as default provider
            this.logger.warn(
                { namespace: partyNamespace },
                'No signing provider match found for namespace, using participant as default and marking wallet as unmatched (disabled)'
            )
            return {
                signingProviderId: SigningProvider.PARTICIPANT,
                matched: false,
            }
        } catch (err) {
            this.logger.error(
                { err, namespace: partyNamespace },
                'Error resolving signing provider, using participant as default and marking wallet as unmatched (disabled)'
            )
            // On error, use participant as default but mark as unmatched
            return {
                signingProviderId: SigningProvider.PARTICIPANT,
                matched: false,
            }
        }
    }

    private async getRightsSnapshot(): Promise<RightsSnapshot> {
        const rights = await this.ledgerClient.getWithRetry(
            '/v2/users/{user-id}/rights',
            defaultRetryableOptions,
            {
                path: {
                    'user-id': this.authContext!.userId,
                },
            }
        )

        const rightsByParty = new Map<string, Set<PartyLevelRight>>()
        const rightsByUser = new Map<string, Set<UserLevelRight>>([
            [this.authContext.userId, new Set<UserLevelRight>()],
        ])

        const getOrCreateRights = (party: string): Set<PartyLevelRight> => {
            const existing = rightsByParty.get(party)
            if (existing) return existing
            const created = new Set<PartyLevelRight>()
            rightsByParty.set(party, created)
            return created
        }

        rights.rights?.forEach((right) => {
            const kind = right.kind
            if (!kind) return

            if ('CanActAs' in kind) {
                const party = kind.CanActAs.value.party
                getOrCreateRights(party).add(PartyLevelRight.CanActAs)
            } else if ('CanExecuteAs' in kind) {
                const party = kind.CanExecuteAs.value.party
                getOrCreateRights(party).add(PartyLevelRight.CanExecuteAs)
            } else if ('CanReadAs' in kind) {
                const party = kind.CanReadAs.value.party
                getOrCreateRights(party).add(PartyLevelRight.CanReadAs)
            } else if ('CanReadAsAnyParty' in kind) {
                rightsByUser
                    .get(this.authContext.userId)
                    ?.add(UserLevelRight.CanReadAsAnyParty)
            } else if ('CanExecuteAsAnyParty' in kind) {
                rightsByUser
                    .get(this.authContext.userId)
                    ?.add(UserLevelRight.CanExecuteAsAnyParty)
            }
        })

        return {
            rightsByParty: new Map(
                [...rightsByParty.entries()].map(([party, rights]) => [
                    party,
                    [...rights],
                ])
            ),
            rightsByUser,
        }
    }

    private async getUserAuthParty(network: {
        auth: { method: string }
    }): Promise<string | null> {
        if (network.auth.method !== 'self_issued') return null

        try {
            const response = await this.ledgerClient.getWithRetry(
                '/v2/users/{user-id}',
                defaultRetryableOptions,
                {
                    path: { 'user-id': this.authContext.userId },
                }
            )
            const user = response.user ?? null
            return canUserUseSelfIssuedAuth(user) ? user.primaryParty : null
        } catch (error) {
            if (isJsCantonError(error) && error.code === 'USER_NOT_FOUND') {
                return null
            } else {
                throw error
            }
        }
    }

    async isWalletSyncNeeded(): Promise<boolean> {
        try {
            const network = await this.store.getCurrentNetwork()
            const existingWallets = await this.store.getWallets()
            const { rightsByParty, rightsByUser } =
                await this.getRightsSnapshot()

            const plan = this.planReconciliation(
                existingWallets,
                network.id,
                rightsByParty
            )

            if (
                plan.newParties.length > 0 ||
                plan.walletsToRestore.length > 0 ||
                plan.walletsWithoutParty.length > 0 ||
                plan.unmatchedWallets.length > 0
            ) {
                return true
            }

            const hasChangedRights = existingWallets.some((w) => {
                if (!(w.status === 'allocated' && !w.disabled)) return false

                const nextRights = rightsByParty.get(w.partyId)
                if (!nextRights) return false
                return !this.sameRights(w.rights, nextRights)
            })

            const currentUserRights = await this.store.getUserRights(network.id)
            const nextUserRights = [
                ...(rightsByUser.get(this.authContext.userId) ??
                    new Set<UserLevelRight>()),
            ]
            const hasChangedUserRights =
                new Set(currentUserRights).size !==
                    new Set(nextUserRights).size ||
                currentUserRights.some(
                    (right) => !nextUserRights.includes(right)
                )

            const authParty = await this.getUserAuthParty(network)
            const hasAuthPartyFlagMismatch =
                network.auth.method === 'self_issued' &&
                existingWallets.some(
                    (wallet) =>
                        Boolean(wallet.isAuthParty) !==
                        (wallet.partyId === authParty)
                )

            return (
                hasChangedRights ||
                hasChangedUserRights ||
                hasAuthPartyFlagMismatch
            )
        } catch (err) {
            this.logger.error({ err }, 'Error checking if sync is needed')
            // On error, return false to avoid showing sync button unnecessarily
            throw err
        }
    }

    // Participant wallets: disable when party not on ledger (participant node reset, namespace changed).
    // Other wallets: mark as initialized so user can re-allocate (e.g. after external signing).
    private async handleWalletsWithoutParty(
        walletsWithoutParty: Wallet[]
    ): Promise<{
        updatedToInitialized: Wallet[]
        updatedToDisabled: Wallet[]
    }> {
        const updatedToInitialized: Wallet[] = []
        const updatedToDisabled: Wallet[] = []

        for (const wallet of walletsWithoutParty) {
            if (wallet.status !== 'allocated' || wallet.disabled) continue

            try {
                if (wallet.signingProviderId === SigningProvider.PARTICIPANT) {
                    this.logger.warn(
                        {
                            partyId: wallet.partyId,
                            signingProviderId: wallet.signingProviderId,
                        },
                        'Participant wallet party not on ledger, disabling (participant namespace changed)'
                    )
                    const disabledWallet: Wallet = {
                        ...wallet,
                        disabled: true,
                        reason: WALLET_DISABLED_REASON.PARTICIPANT_NAMESPACE_CHANGED,
                        ...(wallet.primary && { primary: false }),
                    }
                    await this.store.updateWallet({
                        partyId: wallet.partyId,
                        networkId: wallet.networkId,
                        disabled: true,
                        reason: WALLET_DISABLED_REASON.PARTICIPANT_NAMESPACE_CHANGED,
                        ...(wallet.primary && { primary: false }),
                    })
                    updatedToDisabled.push(disabledWallet)
                } else {
                    this.logger.info(
                        {
                            partyId: wallet.partyId,
                            signingProviderId: wallet.signingProviderId,
                        },
                        'Party not found on participant, marking wallet as initialized'
                    )
                    await this.store.updateWallet({
                        partyId: wallet.partyId,
                        networkId: wallet.networkId,
                        status: 'initialized',
                        ...(wallet.primary && { primary: false }),
                    })
                    const reinitialized: Wallet = {
                        ...wallet,
                        status: 'initialized',
                        ...(wallet.primary && { primary: false }),
                    }
                    updatedToInitialized.push(reinitialized)
                }
            } catch (err) {
                this.logger.warn(
                    { err, partyId: wallet.partyId },
                    'Failed to update wallet'
                )
            }
        }

        return {
            updatedToInitialized,
            updatedToDisabled,
        }
    }

    // Retries provider resolution for wallets disabled with NO_SIGNING_PROVIDER_MATCHED,
    // enabling them in place once a signing provider has their key.
    private async handleUnmatchedWallets(
        unmatchedWallets: Wallet[],
        participantNamespace: string,
        keyCache: ProviderKeyCache
    ): Promise<Wallet[]> {
        const reenabledWallets: Wallet[] = []
        for (const wallet of unmatchedWallets) {
            const resolved = await this.resolveSigningProvider(
                wallet.namespace,
                participantNamespace,
                keyCache
            )
            if (!resolved.matched) continue

            const update = {
                signingProviderId: resolved.signingProviderId,
                publicKey:
                    'publicKey' in resolved
                        ? resolved.publicKey
                        : wallet.namespace,
                disabled: false,
                reason: '',
            }
            this.logger.info(
                { wallet: { ...wallet, ...update } },
                'Wallet sync result, enabling unmatched wallet'
            )
            await this.store.updateWallet({
                partyId: wallet.partyId,
                networkId: wallet.networkId,
                ...update,
            })
            reenabledWallets.push({ ...wallet, ...update })
        }
        return reenabledWallets
    }

    // Creates wallets for parties user has rights to
    private async handlePartiesWithoutWallet(
        newParties: string[],
        networkId: string,
        rightsByParty: Map<string, PartyLevelRight[]>,
        participantNamespace: string,
        keyCache: ProviderKeyCache
    ): Promise<Wallet[]> {
        this.requirePartyAllocator()
        return await Promise.all(
            newParties.map(async (partyId) => {
                const [hint, namespace] = partyId.split('::')

                const resolvedSigningProvider =
                    await this.resolveSigningProvider(
                        namespace,
                        participantNamespace,
                        keyCache
                    )

                const isMatched = resolvedSigningProvider.matched

                const walletPublicKey =
                    resolvedSigningProvider.signingProviderId ===
                    SigningProvider.PARTICIPANT
                        ? namespace
                        : 'publicKey' in resolvedSigningProvider
                          ? resolvedSigningProvider.publicKey
                          : namespace

                const wallet: Wallet = {
                    primary: false,
                    status: 'allocated',
                    partyId,
                    hint,
                    publicKey: walletPublicKey,
                    namespace,
                    networkId,
                    signingProviderId:
                        resolvedSigningProvider.signingProviderId,
                    disabled: !isMatched,
                    userId: this.authContext.userId,
                    rights:
                        rightsByParty.get(partyId) ??
                        WalletSyncService.EMPTY_RIGHTS,
                    ...(!isMatched && {
                        reason: WALLET_DISABLED_REASON.NO_SIGNING_PROVIDER_MATCHED,
                    }),
                }

                this.logger.info({ wallet }, 'Wallet sync result')
                await this.store.addWallet(wallet)
                return wallet
            })
        )
    }

    private async handleRightsUpdates(
        existingAllocatedWallets: Wallet[],
        rightsByParty: Map<string, PartyLevelRight[]>
    ): Promise<Wallet[]> {
        const updatedWallets: Wallet[] = []

        for (const wallet of existingAllocatedWallets) {
            // Absent from the snapshot means the user has no rights for that party.
            // Wallet rights will be set to empty for both syncRights and syncWallets, but status/disabled are updated only by syncWallets.
            const nextRights = [
                ...(rightsByParty.get(wallet.partyId) ??
                    WalletSyncService.EMPTY_RIGHTS),
            ]
            if (this.sameRights(wallet.rights, nextRights)) continue

            await this.store.updateWallet({
                partyId: wallet.partyId,
                networkId: wallet.networkId,
                rights: nextRights,
            })
            updatedWallets.push({ ...wallet, rights: nextRights })
        }

        return updatedWallets
    }

    private async handleRestoredWallets(
        wallets: Wallet[],
        rightsByParty: Map<string, PartyLevelRight[]>
    ): Promise<Wallet[]> {
        const restoredWallets: Wallet[] = []
        for (const wallet of wallets) {
            const update = {
                status: 'allocated' as const,
                rights: [
                    ...(rightsByParty.get(wallet.partyId) ??
                        WalletSyncService.EMPTY_RIGHTS),
                ],
            }
            this.logger.info(
                {
                    partyId: wallet.partyId,
                    signingProviderId: wallet.signingProviderId,
                },
                `Party rights restored, marking initialized wallet as allocated`
            )

            await this.store.updateWallet({
                partyId: wallet.partyId,
                networkId: wallet.networkId,
                ...update,
            })

            restoredWallets.push({ ...wallet, ...update })
        }

        return restoredWallets
    }

    private requirePartyAllocator(): PartyAllocationService {
        if (!this.partyAllocator) {
            throw new Error(
                'Party allocation service is required to sync wallets'
            )
        }
        return this.partyAllocator
    }

    private async storeRights(snapshot: RightsSnapshot): Promise<Wallet[]> {
        const network = await this.store.getCurrentNetwork()
        await this.store.setUserRights(network.id, [
            ...(snapshot.rightsByUser.get(this.authContext.userId) ??
                new Set<UserLevelRight>()),
        ])
        const existingAllocatedWallets = (await this.store.getWallets()).filter(
            (wallet) => wallet.status === 'allocated'
        )
        return this.handleRightsUpdates(
            existingAllocatedWallets,
            snapshot.rightsByParty
        )
    }

    // Discover only auth party by id for self-issued auth login.
    // It's less network intensive than full wallet sync and doesn't allow altering existing wallets before user proves they can sign the self issued token.
    async syncAuthParty(partyId: string): Promise<Wallet | undefined> {
        this.logger.info({ partyId }, 'Starting auth party sync...')
        try {
            this.requirePartyAllocator()
            const network = await this.store.getCurrentNetwork()
            if (network.auth.method !== 'self_issued') {
                return undefined
            }
            const existing = (await this.store.getWallets()).find(
                (wallet) => wallet.partyId === partyId
            )
            if (existing) {
                await this.store.setAuthPartyWallet(partyId)
                return (await this.store.getWallets()).find(
                    (wallet) => wallet.partyId === partyId
                )
            }

            const [hint, namespace] = partyId.split('::')
            if (!hint || !namespace) return undefined

            const participantNamespace = await this.getParticipantNamespace()
            if (namespace === participantNamespace) {
                this.logger.info(
                    { partyId },
                    'Auth party uses the participant namespace, skipping'
                )
                return undefined
            }

            const resolved = await this.resolveSigningProvider(
                namespace,
                participantNamespace
            )
            if (
                !resolved.matched ||
                resolved.signingProviderId === SigningProvider.PARTICIPANT
            ) {
                this.logger.info(
                    { partyId },
                    'No signing provider matched auth party, skipping'
                )
                return undefined
            }

            const { rightsByParty } = await this.getRightsSnapshot()
            const wallet: Wallet = {
                primary: false,
                status: 'allocated',
                partyId,
                hint,
                publicKey: resolved.publicKey,
                namespace,
                networkId: network.id,
                signingProviderId: resolved.signingProviderId,
                userId: this.authContext.userId,
                rights:
                    rightsByParty.get(partyId) ??
                    WalletSyncService.EMPTY_RIGHTS,
                isAuthParty: true,
            }
            await this.store.addWallet(wallet)
            await this.store.setAuthPartyWallet(partyId)
            return (await this.store.getWallets()).find(
                (stored) => stored.partyId === partyId
            )
        } catch (err) {
            this.logger.error({ err, partyId }, 'Auth party sync failed.')
            throw err
        }
    }

    async syncRights(): Promise<Wallet[]> {
        this.logger.info('Starting rights sync...')
        try {
            const updated = await this.storeRights(
                await this.getRightsSnapshot()
            )
            this.logger.info(
                { updated: updated.map((wallet) => wallet.partyId) },
                'Rights sync completed.'
            )
            return updated
        } catch (err) {
            this.logger.error({ err }, 'Rights sync failed.')
            throw err
        }
    }

    private generateSyncReport({
        newWallets,
        updatedToInitialized,
        updatedToDisabled,
        updatedToEnabled,
        updatedToAllocated,
        rightsUpdatedWallets,
        existingWallets,
        walletsAfterAuthParty,
    }: {
        newWallets: Wallet[]
        updatedToInitialized: Wallet[]
        updatedToDisabled: Wallet[]
        updatedToEnabled: Wallet[]
        updatedToAllocated: Wallet[]
        rightsUpdatedWallets: Wallet[]
        existingWallets: Wallet[]
        walletsAfterAuthParty?: Wallet[]
    }): SyncWalletsResult {
        const added = new Set<string>()
        const updated = new Set<string>()
        const disabled = new Set<string>()

        for (const wallet of newWallets) {
            if (wallet.disabled) disabled.add(wallet.partyId)
            else added.add(wallet.partyId)
        }
        for (const wallet of updatedToDisabled) {
            disabled.add(wallet.partyId)
        }
        for (const wallet of updatedToInitialized) {
            if (!disabled.has(wallet.partyId)) updated.add(wallet.partyId)
        }
        for (const wallet of updatedToEnabled) {
            updated.add(wallet.partyId)
        }

        for (const wallet of updatedToAllocated) {
            updated.add(wallet.partyId)
        }
        for (const wallet of rightsUpdatedWallets) {
            if (
                added.has(wallet.partyId) ||
                disabled.has(wallet.partyId) ||
                updated.has(wallet.partyId)
            ) {
                continue
            }
            if (wallet.disabled) disabled.add(wallet.partyId)
            else updated.add(wallet.partyId)
        }

        const authPartyBefore = new Map(
            existingWallets.map((wallet) => [
                wallet.partyId,
                Boolean(wallet.isAuthParty),
            ])
        )
        for (const wallet of walletsAfterAuthParty ?? []) {
            if (
                Boolean(wallet.isAuthParty) ===
                (authPartyBefore.get(wallet.partyId) ?? false)
            ) {
                continue
            }
            if (added.has(wallet.partyId) || disabled.has(wallet.partyId)) {
                continue
            }
            updated.add(wallet.partyId)
        }

        return {
            added: [...added],
            updated: [...updated],
            disabled: [...disabled],
        }
    }

    private planReconciliation(
        wallets: Wallet[],
        networkId: string,
        rightsByParty: Map<string, PartyLevelRight[]>
    ): ReconciliationPlan {
        const networkWallets = wallets.filter((w) => w.networkId === networkId)
        const knownParties = new Set(networkWallets.map((w) => w.partyId))

        return {
            newParties: [...rightsByParty.keys()].filter(
                (p) => !knownParties.has(p)
            ),
            walletsToRestore: networkWallets.filter(
                (w) =>
                    w.status === 'initialized' &&
                    !w.disabled &&
                    rightsByParty.has(w.partyId)
            ),
            walletsWithoutParty: networkWallets.filter(
                (w) =>
                    w.status === 'allocated' &&
                    !w.disabled &&
                    !rightsByParty.has(w.partyId)
            ),
            unmatchedWallets: networkWallets.filter(
                (w) =>
                    w.status === 'allocated' &&
                    w.disabled &&
                    w.reason ===
                        WALLET_DISABLED_REASON.NO_SIGNING_PROVIDER_MATCHED &&
                    rightsByParty.has(w.partyId)
            ),
        }
    }

    async syncWallets(): Promise<SyncWalletsResult> {
        this.logger.info('Starting wallet sync...')
        try {
            this.requirePartyAllocator()
            const participantNamespace = await this.getParticipantNamespace()
            const network = await this.store.getCurrentNetwork()
            this.logger.info({ network }, 'Current network')

            const snapshot = await this.getRightsSnapshot()
            const rightsUpdatedWallets = await this.storeRights(snapshot)

            const { rightsByParty } = snapshot

            const existingWallets = await this.store.getWallets()
            this.logger.info({ existingWallets }, 'Existing wallets')

            const plan = this.planReconciliation(
                existingWallets,
                network.id,
                rightsByParty
            )

            const { updatedToInitialized, updatedToDisabled } =
                await this.handleWalletsWithoutParty(plan.walletsWithoutParty)

            const updatedToAllocated = await this.handleRestoredWallets(
                plan.walletsToRestore,
                rightsByParty
            )

            this.logger.info(
                {
                    newParties: plan.newParties,
                    updatedToInitialized: updatedToInitialized.map(
                        (w) => w.partyId
                    ),
                    updatedToDisabled: updatedToDisabled.map((w) => w.partyId),
                    updatedToAllocated: updatedToAllocated.map(
                        (w) => w.partyId
                    ),
                },
                'Wallets reconciled with ledger rights'
            )

            // Shared across both resolution passes, so each provider is asked for its keys once per sync
            const keyCache: ProviderKeyCache = new Map()

            // Wallets no signing provider matched yet are retried every sync, so they
            // are enabled once a provider (e.g. Blockdaemon) learns about their key
            const updatedToEnabled = await this.handleUnmatchedWallets(
                plan.unmatchedWallets,
                participantNamespace,
                keyCache
            )

            const newWallets = await this.handlePartiesWithoutWallet(
                plan.newParties,
                network.id,
                rightsByParty,
                participantNamespace,
                keyCache
            )

            // Primary wallet must be allocated, enabled wallet. Set one when there is no primary or when current primary is not usable
            const networkWallets = await this.store.getWallets()
            const primaryWallet = networkWallets.find((w) => w.primary)
            const allocatedWallets = networkWallets.filter(
                (w) => w.status === 'allocated' && !w.disabled
            )
            const needsPrimaryReset =
                !primaryWallet ||
                !(
                    primaryWallet.status === 'allocated' &&
                    !primaryWallet.disabled
                )
            if (needsPrimaryReset && allocatedWallets.length > 0) {
                await this.store.setPrimaryWallet(allocatedWallets[0].partyId)
                this.logger.info(
                    `Set ${allocatedWallets[0].partyId} as primary wallet in network ${network.id}`
                )
            }

            // On self-issued auth networks set wallet.isAuthParty to true for a party that is in user.primaryParty, if every other setting of user enables primary party authentication
            let walletsAfterAuthParty: Wallet[] | undefined
            if (network.auth.method === 'self_issued') {
                const authParty = await this.getUserAuthParty(network)
                await this.store.setAuthPartyWallet(authParty ?? null)
                walletsAfterAuthParty = await this.store.getWallets()
            }

            const report = this.generateSyncReport({
                newWallets,
                updatedToInitialized,
                updatedToDisabled,
                updatedToEnabled,
                updatedToAllocated,
                rightsUpdatedWallets,
                existingWallets,
                walletsAfterAuthParty,
            })

            this.logger.info(report, 'Wallet sync completed.')

            return report
        } catch (err) {
            this.logger.error({ err }, 'Wallet sync failed.')
            throw err
        }
    }
}
