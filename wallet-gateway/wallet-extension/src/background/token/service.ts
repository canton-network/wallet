// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { rpcErrors } from '@canton-network/core-rpc-errors'
import type {
    AllocationRequestView,
    AllocationView,
} from '@canton-network/core-token-standard'
import {
    amuletPreapprovalCancelCommand,
    coversOtherInstruments,
    findUtilityPreapproval,
    readUtilityPreapprovals,
    type TransactionHistoryPage,
    utilityPreapprovalCreateCommand,
    utilityPreapprovalWithdrawCommand,
} from '@canton-network/core-token-standard-service'
import type { PrettyContract } from '@canton-network/core-tx-parser'
import type { PartyId } from '@canton-network/core-types'
import type { AuthContext } from '@canton-network/core-wallet-auth'
import {
    type CurrentNetworkWalletFilter,
    hashAccessToken,
    type Network,
    type Transaction,
} from '@canton-network/core-wallet-store'
import {
    type CreateAllocationParams,
    type CreateTransferParams,
    createPreapprovalPending,
    normalizeRegistryUrl,
    type PendingToggles,
    type PreapprovalKind,
    type PreapprovalPending,
    preapprovalKey,
    preapprovalKind,
    type PreapprovalParams,
    type PreapprovalStatus,
    type RegistryInstrument,
    resolveTransferVersion,
    tapAmountError,
    type TapParams,
    type TransactionHistoryPageParams,
    type TransferChoiceParams,
    type WithdrawAllocationParams,
} from '@canton-network/core-wallet-ui-components/react/token'
import type { AssetBody, PreparedCommand } from '@canton-network/wallet-sdk'
import { storage } from 'wxt/utils/storage'

import { EXTENSION_ORIGIN } from '@/shared/auth-protocol.ts'
import { isNotSubmitted, notSubmittedError } from '@/shared/transfer-errors.ts'

import type { AuthContextStore } from '../auth-context.ts'
import type { PrepareExecuteParams } from '../controllers/dapp/rpc-gen/typings.ts'
import type { TransactionSubmitter } from '../controllers/user/transactions.ts'
import type { AmuletSettings, AmuletStore } from '../store/amulet.ts'
import type { ExtensionStore, WalletStore } from '../store/index.ts'
import { defaultRegistryUrls, type RegistryStore } from '../store/registries.ts'
import { prepareTransaction } from '../transactions/prepare.ts'
import { actingParty, submitTransaction } from '../transactions/submit.ts'
import { TX_APPROVAL_TIMEOUT_MS } from '../tx-approval.ts'
import type { HistoryPageRequest } from './history.ts'
import { registryAdmin, registryInstruments } from './instruments.ts'
import type {
    AmuletSdk,
    AmuletSdkConfig,
    TokenSdk,
    TokenSdkConfig,
} from './sdk.ts'
import type { UtilityPreapprovals } from './utility-preapprovals.ts'

/** The SDK's holdings parameters, without `continueUntilCompletion`. */
export type ListHoldingsParams = {
    partyId: PartyId
    includeLocked?: boolean
    limit?: number
    offset?: number
}

type Holdings<V extends 'v1' | 'v2'> = Awaited<
    ReturnType<TokenSdk['token'][V]['utxos']['list']>
>

type PendingTransfers<V extends 'v1' | 'v2'> = Awaited<
    ReturnType<TokenSdk['token'][V]['transfer']['pending']>
>

/** A registry, with its admin party if it answered with valid metadata. */
export interface RegistryEntry {
    url: string
    adminId?: string
    /** Why there is no admin party. */
    error?: string
}

/** The registries of the current network. */
export interface RegistryList {
    networkId: string
    registries: RegistryEntry[]
}

/** A transfer prepared on the ledger and stored, waiting for the user. */
export interface PreparedTransfer {
    transactionId: string
    commandId: string
    preparedTransaction: string
    preparedTransactionHash: string
    /** An ISO 8601 date. */
    createdAt: string
    partyId: PartyId
}

/**
 * How long a prepared transfer waits for the user, as long as a dApp's
 * transaction does.
 */
const REVIEW_TIMEOUT_MS = TX_APPROVAL_TIMEOUT_MS

// The network a review was prepared on, by transaction id. The row can't
// hold it: core rewrites the row on each status change without its
// `networkId`, and sends the payload to the ledger. Session storage
// outlives a worker restart.
const reviewNetworkKey = (transactionId: string) =>
    `session:reviewNetwork:${transactionId}` as const

const reviewNetworks = {
    get: (transactionId: string) =>
        storage.getItem<string>(reviewNetworkKey(transactionId)),
    set: (transactionId: string, networkId: string) =>
        storage.setItem(reviewNetworkKey(transactionId), networkId),
    // A record left behind only refers to a removed row.
    forget: (transactionId: string) =>
        storage.removeItem(reviewNetworkKey(transactionId)).catch(() => {}),
}

// The preapproval toggles that started and that the status reads don't
// show yet, by network and party. Session storage outlives the popup and a
// worker restart.
const pendingTogglesKey = (networkId: string, partyId: string) =>
    `session:preapprovalToggles:${networkId}:${partyId}` as const

// One per network, shared by the reads and the writes, so that their
// updates of the stored toggles run one at a time.
const pendingByNetwork = new Map<string, PreapprovalPending>()

function pendingTogglesOn(networkId: string): PreapprovalPending {
    let pending = pendingByNetwork.get(networkId)
    if (!pending) {
        pending = createPreapprovalPending({
            get: async (partyId) =>
                (await storage.getItem<PendingToggles>(
                    pendingTogglesKey(networkId, partyId)
                )) ?? {},
            set: (partyId, toggles) =>
                Object.keys(toggles).length === 0
                    ? storage.removeItem(pendingTogglesKey(networkId, partyId))
                    : storage.setItem(
                          pendingTogglesKey(networkId, partyId),
                          toggles
                      ),
        })
        pendingByNetwork.set(networkId, pending)
    }
    return pending
}

/**
 * The token API for the extension pages, with the SDK's nesting. The SDK
 * itself stays in the background: it also has the ledger, party and keys
 * APIs, and holds the user's token.
 */
export type TokenService = {
    token: {
        /** The instruments of the current network's registries. */
        instruments(): Promise<RegistryInstrument[]>
        /**
         * The registries of the current network. The writes take the
         * `networkId` that `list` returned, and reject when the current
         * network has changed since.
         */
        registries: {
            /** Asks each registry for its admin party, at once. */
            list(): Promise<RegistryList>
            /**
             * Adds the registry once it answers with valid metadata. Rejects
             * an invalid URL, one already listed, or an admin party that
             * cannot be verified as unique. When the new registry gives no
             * response, rejects with an error that `isRegistryUnreachable`
             * accepts.
             */
            add(networkId: string, url: string): Promise<void>
            /** `url` as `list` returned it. */
            remove(networkId: string, url: string): Promise<void>
            /** Adds missing defaults only if they do not duplicate an admin party. */
            restoreDefaults(networkId: string): Promise<void>
        }
        /**
         * The extension page's review is the approval, so no prompt opens.
         * The writes reject with an `Error`. Only an error that
         * `isNotSubmitted` accepts means the transaction can't have
         * executed.
         */
        transfer: {
            /** Prepares the transfer for the page's review, before signing. */
            prepare(params: CreateTransferParams): Promise<PreparedTransfer>
            /**
             * Signs and executes the prepared transfer, and resolves once
             * executed. Safe to repeat: a signed one is executed again
             * without signing, an executed one resolves.
             */
            submit(transactionId: string): Promise<void>
            /** Removes the prepared transfer, unless it is signed or being submitted. */
            discard(transactionId: string): Promise<void>
            /**
             * The choices prepare, sign and execute in one call. v2 acts as
             * `partyId` alone; `actors` is ignored.
             */
            withdraw(params: TransferChoiceParams): Promise<void>
            accept(params: TransferChoiceParams): Promise<void>
            reject(params: TransferChoiceParams): Promise<void>
        }
        /**
         * v1 allocations. Each write prepares, signs and executes in one
         * call, with the transfer choices' errors.
         */
        allocation: {
            /** Only for a leg that `partyId` sends. */
            create(params: CreateAllocationParams): Promise<void>
            withdraw(params: WithdrawAllocationParams): Promise<void>
        }
        history: {
            /**
             * One page of the party's token standard transactions, newest
             * first, ending at `endInclusive` (the ledger end when absent).
             * Pass a page's `beginExclusive` to read the next older one.
             * Each call reads the ledger: the background keeps nothing
             * between pages. Rejects with an `Error`.
             */
            page(
                params: TransactionHistoryPageParams
            ): Promise<TransactionHistoryPage>
        }
        v1: {
            utxos: {
                list(params: ListHoldingsParams): Promise<Holdings<'v1'>>
            }
            transfer: {
                pending(partyId: PartyId): Promise<PendingTransfers<'v1'>>
            }
            allocation: {
                pending(
                    partyId: PartyId
                ): Promise<PrettyContract<AllocationView>[]>
                request: {
                    pending(
                        partyId: PartyId
                    ): Promise<PrettyContract<AllocationRequestView>[]>
                }
            }
        }
        v2: {
            utxos: {
                list(params: ListHoldingsParams): Promise<Holdings<'v2'>>
            }
            transfer: {
                pending(partyId: PartyId): Promise<PendingTransfers<'v2'>>
            }
        }
    }
    /**
     * Amulet and transfer preapprovals, for the network's Amulet settings
     * and registries. A network without Amulet settings has no Amulet
     * features. The writes have the transfer choices' errors, and resolve
     * once executed, not once scan or the ledger read shows the change.
     */
    amulet: {
        /** The current network's Amulet registry, or `null` without settings. */
        registryUrl(): Promise<string | null>
        /** Whether scan says the current network is a DevNet. */
        isDevNet(): Promise<boolean>
        /** Taps Amulet for `partyId`, on a DevNet only. */
        tap(params: TapParams): Promise<void>
        preapproval: {
            /**
             * Every instrument's preapproval for `partyId`. A row whose read
             * fails carries its error, and the other rows are still read.
             */
            status(partyId: PartyId): Promise<PreapprovalStatus[]>
            /** Does nothing when the preapproval is already there. */
            enable(params: PreapprovalParams): Promise<void>
            /** Does nothing when there is no preapproval. */
            disable(params: PreapprovalParams): Promise<void>
        }
    }
}

export interface TokenServiceDeps {
    authContext: Pick<AuthContextStore, 'load'>
    /** The wallet store, not yet scoped to a user. */
    getStore: () => Promise<WalletStore>
    registries: RegistryStore
    /** `createTokenSdk`. Tests pass a fake. */
    createSdk: (config: TokenSdkConfig) => Promise<TokenSdk>
    submitter: Pick<TransactionSubmitter, 'sign' | 'execute'>
    /** `fetchHistoryPage` from `history.ts`. Tests pass a fake. */
    fetchHistoryPage: (
        request: HistoryPageRequest
    ) => Promise<TransactionHistoryPage>
    amuletSettings: AmuletStore
    /** `createAmuletSdk`. Tests pass a fake. */
    createAmuletSdk: (config: AmuletSdkConfig) => Promise<AmuletSdk>
    utilityPreapprovals: UtilityPreapprovals
}

/**
 * Every method needs a signed-in user and builds the SDK for the current
 * network. A method that takes a `partyId` only accepts the user's wallets.
 */
interface SignedIn {
    context: AuthContext
    store: ExtensionStore
}

/** A signed-in user whose write runs in the extension's session. */
interface Writer extends SignedIn {
    sessionId: string
    network: Network
}

// Messaging sends a rejection that is no `Error` as `{}`, and the page's
// promise resolves with it, as if the transfer had executed. The ledger
// rejects with its JSON error, `{ code, cause }`.
function toError(
    cause: unknown,
    fallback = 'The transfer failed without an error message'
): Error {
    if (cause instanceof Error) return cause
    if (typeof cause === 'string' && cause !== '') return new Error(cause)
    const { code, cause: reason } = (cause ?? {}) as {
        code?: unknown
        cause?: unknown
    }
    if (typeof reason === 'string' && reason !== '') {
        return new Error(
            typeof code === 'string' ? `${code}: ${reason}` : reason
        )
    }
    return new Error(fallback)
}

/**
 * `store`, kept on `network`. The store takes the network from the first
 * session with the user's token, and a reconnect moves a session to the
 * end, so it can change while a write runs.
 */
function onNetwork(store: ExtensionStore, network: Network): ExtensionStore {
    const wallets = (filter?: CurrentNetworkWalletFilter) =>
        store.getAllWallets({ ...filter, networkIds: [network.id] })
    const pinned: Partial<ExtensionStore> = {
        getCurrentNetwork: async () => network,
        getWallets: wallets,
        getWallet: async (partyId) =>
            (await wallets()).find((wallet) => wallet.partyId === partyId) ??
            null,
        getPrimaryWallet: async () =>
            (await wallets()).find((wallet) => wallet.primary),
    }
    return new Proxy(store, {
        get(target, key) {
            if (Object.hasOwn(pinned, key)) {
                return pinned[key as keyof ExtensionStore]
            }
            const value: unknown = Reflect.get(target, key, target)
            return typeof value === 'function' ? value.bind(target) : value
        },
    })
}

const messageOf = (cause: unknown) =>
    cause instanceof Error ? cause.message : String(cause)

/**
 * `url`, normalised. Throws unless it is an http or https URL without a
 * user name or password.
 */
function registryUrlOf(url: unknown): string {
    let parsed: URL | undefined
    try {
        parsed = typeof url === 'string' ? new URL(url.trim()) : undefined
    } catch {
        // Rejected below.
    }
    if (parsed?.protocol !== 'http:' && parsed?.protocol !== 'https:') {
        throw new Error('The registry URL must be an http or https URL')
    }
    // Fetch refuses such a URL, and its error would echo the password.
    if (parsed.username || parsed.password) {
        throw new Error("A registry URL can't contain a user name or password")
    }
    return normalizeRegistryUrl(parsed.href)
}

async function registryEntry(url: string): Promise<RegistryEntry> {
    try {
        return { url, adminId: await registryAdmin(url) }
    } catch (cause) {
        return { url, error: messageOf(cause) }
    }
}

async function assertUniqueRegistryAdmin(
    url: string,
    listedUrls: readonly string[]
): Promise<void> {
    const adminId = await registryAdmin(url)
    const entries = await Promise.all(listedUrls.map(registryEntry))
    const twin = entries.find((entry) => entry.adminId === adminId)
    if (twin) {
        throw new Error(
            `${twin.url} already lists the instruments of ${adminId}`
        )
    }
    const unverified = entries.find((entry) => entry.adminId === undefined)
    if (unverified) {
        throw new Error(
            `Couldn't verify the admin party for ${unverified.url}. Check that registry and try again.`
        )
    }
}

function unknownOutcome(reason: string): Error {
    return rpcErrors.internal({
        message: `The outcome of the transaction is unknown: ${reason}`,
    })
}

/** Runs a step before signing: if it fails, nothing can have executed. */
async function beforeSigning<T>(step: () => Promise<T>): Promise<T> {
    try {
        return await step()
    } catch (cause) {
        throw notSubmittedError(toError(cause).message)
    }
}

/**
 * Messaging doesn't check types: refuses a call without its parameters
 * before they are read.
 */
function paramsOf<T extends object>(params: T | null | undefined): T {
    if (typeof params !== 'object' || params === null) {
        throw notSubmittedError('The request has no parameters')
    }
    return params
}

export function createTokenService({
    authContext,
    getStore,
    registries,
    createSdk,
    submitter,
    fetchHistoryPage,
    amuletSettings,
    createAmuletSdk,
    utilityPreapprovals,
}: TokenServiceDeps): TokenService {
    // The transactions a `submit` is signing or executing, or a cleanup is
    // removing. A worker stop ends those calls too, so a set lost with the
    // worker leaves none of them unprotected.
    const claims = new Set<string>()

    /** Removes the review unless another call holds it. */
    async function removeUnclaimed(
        store: ExtensionStore,
        transactionId: string
    ): Promise<void> {
        if (claims.has(transactionId)) return
        claims.add(transactionId)
        try {
            await removeReview(store, transactionId)
        } finally {
            claims.delete(transactionId)
        }
    }

    /**
     * The SDK for `user` and its current network. Callers load the user once
     * and pass it, so a sign-in that happens meanwhile can't mix one user's
     * ownership check with another user's token.
     */
    async function sdkFor({ context, store }: SignedIn): Promise<TokenSdk> {
        return sdkOn(await store.getCurrentNetwork(), context)
    }

    async function sdkOn(
        network: Network,
        context: AuthContext
    ): Promise<TokenSdk> {
        return createSdk({
            network,
            accessToken: context.accessToken,
            registries: await registries.forNetwork(network.id),
        })
    }

    /**
     * Throws unless `partyId` is one of the user's wallets. Messaging
     * doesn't check types, so a missing or non-string `partyId` is rejected
     * here.
     */
    async function assertOwner(
        { store }: SignedIn,
        partyId: unknown
    ): Promise<void> {
        if (typeof partyId !== 'string' || partyId === '') {
            throw new Error('A partyId is required')
        }
        const wallets = await store.getWallets()
        if (!wallets.some((wallet) => wallet.partyId === partyId)) {
            throw new Error(`Party ${partyId} does not belong to user`)
        }
    }

    async function ownerOf(partyId: unknown): Promise<SignedIn> {
        const user = await signedIn()
        await assertOwner(user, partyId)
        return user
    }

    /**
     * The signed-in user, in the extension's session, once `partyId` is one
     * of their wallets on that session's network. Its store stays on that
     * network.
     */
    async function writerFor(partyId: unknown): Promise<Writer> {
        return writerOf(await signedIn(), partyId)
    }

    /** The extension session's network, which the store must be on too. */
    async function sessionNetwork(
        user: SignedIn
    ): Promise<{ sessionId: string; network: Network }> {
        const session = await extensionSession(user)
        // The store takes the network, and so the wallets and the ledger,
        // from the first session with the user's token, which can be
        // another origin's on another network.
        const network = await user.store.getCurrentNetwork()
        if (session.network !== network.id) {
            throw new Error(
                `The extension is connected to ${session.network}, but the wallet would use ${network.id}`
            )
        }
        return { sessionId: session.id, network }
    }

    async function writerOf(user: SignedIn, partyId: unknown): Promise<Writer> {
        const { sessionId, network } = await sessionNetwork(user)
        const writer = {
            ...user,
            store: onNetwork(user.store, network),
            sessionId,
            network,
        }
        await assertOwner(writer, partyId)
        return writer
    }

    async function sdkForParty(partyId: unknown): Promise<TokenSdk> {
        return sdkFor(await ownerOf(partyId))
    }

    async function currentNetworkId(): Promise<string> {
        const { store } = await signedIn()
        return (await store.getCurrentNetwork()).id
    }

    // A registry write per network at a time, so that the checks of `add`
    // and its save run as one step. The vault queue isn't held meanwhile.
    const registryWrites = new Map<string, Promise<unknown>>()

    function writeRegistries(
        networkId: unknown,
        write: () => Promise<void>
    ): Promise<void> {
        if (typeof networkId !== 'string' || networkId === '') {
            return Promise.reject(new Error('A networkId is required'))
        }
        const step = async () => {
            const current = await currentNetworkId()
            if (current !== networkId) {
                throw new Error(
                    `The extension is connected to ${current} now, not ${networkId}. Check the registries again.`
                )
            }
            await write()
        }
        const result = (registryWrites.get(networkId) ?? Promise.resolve())
            .catch(() => {})
            .then(step)
        const tail = result.catch(() => {})
        registryWrites.set(networkId, tail)
        void tail.then(() => {
            if (registryWrites.get(networkId) === tail) {
                registryWrites.delete(networkId)
            }
        })
        return result
    }

    async function addRegistry(networkId: string, url: string): Promise<void> {
        const normalized = registryUrlOf(url)
        const urls = await registries.forNetwork(networkId)
        if (urls.includes(normalized)) {
            throw new Error(`${normalized} is already in the list`)
        }
        await assertUniqueRegistryAdmin(normalized, urls)
        await registries.add(networkId, normalized)
    }

    async function restoreDefaultRegistries(networkId: string): Promise<void> {
        const urls = [...(await registries.forNetwork(networkId))]
        const missing = defaultRegistryUrls(networkId).filter(
            (url) => !urls.includes(url)
        )
        if (missing.length === 0) return

        for (const url of missing) {
            // A default can be restored offline when it will be the only registry.
            if (urls.length > 0) await assertUniqueRegistryAdmin(url, urls)
            urls.push(url)
        }
        await registries.restoreDefaults(networkId)
    }

    async function signedIn(): Promise<SignedIn> {
        const context = await authContext.load()
        if (!context) throw new Error('Not signed in')
        return { context, store: (await getStore()).withAuthContext(context) }
    }

    async function findAsset(
        sdk: TokenSdk,
        { admin, id }: CreateTransferParams['instrumentId']
    ): Promise<AssetBody> {
        const asset = (await sdk.token.assets()).find(
            (candidate) => candidate.admin === admin && candidate.id === id
        )
        if (!asset) {
            throw new Error(
                `Instrument ${id} of ${admin} is not in the network's registries`
            )
        }
        return asset
    }

    /**
     * The extension's session for the user's token, on `networkId` if
     * given.
     */
    async function extensionSession(
        { context, store }: SignedIn,
        networkId?: string
    ) {
        const accessTokenHash = await hashAccessToken(context.accessToken)
        const session = (await store.listSessions()).find(
            (candidate) =>
                candidate.origin === EXTENSION_ORIGIN &&
                candidate.accessTokenHash === accessTokenHash &&
                (networkId === undefined || candidate.network === networkId)
        )
        if (!session) throw new Error('The extension is not connected')
        return session
    }

    // Signing out removes the session but leaves the token and the keys,
    // so a write already under way checks it is still connected. A
    // reconnect replaces the session on the same network, so any
    // extension session there will do.
    async function assertConnected(writer: Writer): Promise<void> {
        await extensionSession(writer, writer.network.id)
    }

    /**
     * Prepares a command as `partyId` and stores it as pending. Returns the
     * transaction's id.
     */
    async function prepareCommand(
        writer: Writer,
        partyId: PartyId,
        [command, disclosedContracts]: PreparedCommand
    ): Promise<string> {
        await assertConnected(writer)
        const { context, store } = writer
        const transactionId = crypto.randomUUID()
        const commandId = crypto.randomUUID()
        await prepareTransaction(store, context, {
            transactionId,
            commandId,
            origin: EXTENSION_ORIGIN,
            params: {
                commandId,
                commands: [command] as PrepareExecuteParams['commands'],
                actAs: [partyId],
                disclosedContracts,
            },
        })
        return transactionId
    }

    /** Signs and executes a prepared transaction in the extension's session. */
    async function signAndExecute(
        writer: Writer,
        transactionId: string
    ): Promise<void> {
        const { context, store, sessionId } = writer
        await settle(writer, transactionId, () =>
            submitTransaction(connected(writer), {
                store,
                auth: context,
                sessionId,
                transactionId,
            })
        )
    }

    /**
     * Runs a step that may sign or execute, and tells a failure after which
     * the transaction can't have executed from one whose outcome is unknown.
     */
    async function settle(
        { store }: Writer,
        transactionId: string,
        step: () => Promise<unknown>
    ): Promise<void> {
        try {
            await step()
        } catch (cause) {
            const message = toError(cause).message
            // Unsigned, it can't reach the ledger. Once signed, even a
            // `failed` row is no proof: the ledger's timeout waiting for
            // the completion is recorded as `failed` too.
            if (await removeReview(store, transactionId)) {
                throw notSubmittedError(message)
            }
            throw unknownOutcome(message)
        }
    }

    /** Removes the transaction if it is still pending. Resolves whether it did. */
    async function removeReview(
        store: ExtensionStore,
        transactionId: string
    ): Promise<boolean> {
        const removed = await store
            .removePendingTransaction(transactionId)
            .catch(() => false)
        if (removed) await reviewNetworks.forget(transactionId)
        return removed
    }

    /** `submitter`, checking before each step that `writer` is connected. */
    function connected(
        writer: Writer
    ): Pick<TransactionSubmitter, 'sign' | 'execute'> {
        return {
            sign: async (...args) => {
                await assertConnected(writer)
                return submitter.sign(...args)
            },
            execute: async (...args) => {
                await assertConnected(writer)
                return submitter.execute(...args)
            },
        }
    }

    // Spell out the fields, so that a caller can't pass options the
    // service doesn't expose.
    const holdingsParams = ({
        partyId,
        includeLocked,
        limit,
        offset,
    }: ListHoldingsParams): ListHoldingsParams => ({
        partyId,
        includeLocked,
        limit,
        offset,
    })

    const isExpired = ({ createdAt }: Transaction) =>
        !createdAt || Date.now() - createdAt.getTime() >= REVIEW_TIMEOUT_MS

    /** Removes the user's prepared transfers the user left unanswered. */
    async function removeExpiredReviews({ store }: Writer): Promise<void> {
        const expired = (await store.listAllPendingTransactions()).filter(
            (transaction) =>
                transaction.origin === EXTENSION_ORIGIN &&
                transaction.status === 'pending' &&
                isExpired(transaction)
        )
        for (const { id } of expired) {
            await removeUnclaimed(store, id)
        }
    }

    function prepare({
        sender,
        receiver,
        instrumentId,
        amount,
        expiry,
        memo,
        tokenStandardVersion,
    }: CreateTransferParams): Promise<PreparedTransfer> {
        return beforeSigning(async () => {
            const writer = await writerFor(sender)
            await removeExpiredReviews(writer)
            const expirationDate = new Date(expiry)
            if (Number.isNaN(expirationDate.getTime())) {
                throw new Error('The expiry is not a valid date')
            }
            const sdk = await sdkOn(writer.network, writer.context)
            const asset = await findAsset(sdk, instrumentId)
            const { used } = resolveTransferVersion(asset, tokenStandardVersion)
            const params = {
                sender,
                recipient: receiver,
                amount,
                instrumentId: asset.id,
                registryUrl: asset.registryUrl,
                expirationDate,
                memo,
            }
            const command =
                used === 'v2'
                    ? await sdk.token.v2.transfer.create(params)
                    : await sdk.token.v1.transfer.create(params)
            const transactionId = await prepareCommand(writer, sender, command)
            let transaction: Transaction | undefined
            try {
                await reviewNetworks.set(transactionId, writer.network.id)
                transaction = await writer.store.getTransaction(transactionId)
                if (!transaction?.createdAt) {
                    throw new Error('The prepared transfer was not stored')
                }
            } catch (cause) {
                // The page gets no id to discard it with.
                await removeReview(writer.store, transactionId)
                throw cause
            }
            return {
                transactionId,
                commandId: transaction.commandId,
                preparedTransaction: transaction.preparedTransaction,
                preparedTransactionHash: transaction.preparedTransactionHash,
                createdAt: transaction.createdAt.toISOString(),
                partyId: sender,
            }
        })
    }

    /**
     * A writer for the transaction's acting party, on the network it was
     * prepared on.
     */
    async function writerForReview(
        user: SignedIn,
        transaction: Transaction
    ): Promise<Writer> {
        const writer = await writerOf(user, actingParty(transaction))
        const preparedOn = await reviewNetworks.get(transaction.id)
        if (preparedOn !== writer.network.id) {
            throw new Error(
                `The transfer was prepared on ${preparedOn ?? 'another network'}, but the extension is connected to ${writer.network.id}`
            )
        }
        return writer
    }

    async function submit(transactionId: string): Promise<void> {
        if (typeof transactionId !== 'string' || transactionId === '') {
            throw notSubmittedError(
                'There is no prepared transfer with this id'
            )
        }
        if (claims.has(transactionId)) {
            throw unknownOutcome('another request is handling it')
        }
        claims.add(transactionId)
        try {
            let user: SignedIn
            let transaction: Transaction | undefined
            // Without the row, an earlier submit may have reached the
            // ledger.
            try {
                user = await signedIn()
                transaction = await user.store.getTransaction(transactionId)
            } catch (cause) {
                throw unknownOutcome(toError(cause).message)
            }
            if (transaction?.origin !== EXTENSION_ORIGIN) {
                throw notSubmittedError(
                    'There is no prepared transfer with this id'
                )
            }
            await submitAs(user, transaction)
        } finally {
            claims.delete(transactionId)
        }
    }

    /**
     * Acts on the stored status. Executed rows lose their acting party, so
     * only the statuses that need the ledger build a writer.
     */
    async function submitAs(
        user: SignedIn,
        transaction: Transaction
    ): Promise<void> {
        const { id } = transaction
        switch (transaction.status) {
            case 'pending': {
                if (isExpired(transaction)) {
                    if (await removeReview(user.store, id)) {
                        throw notSubmittedError(
                            'The review expired. Review the transfer again.'
                        )
                    }
                    return submitAs(user, await afterFailedRemoval(user, id))
                }
                const writer = await writerForReview(user, transaction).catch(
                    async (cause: unknown) => {
                        const message = toError(cause).message
                        if (await removeReview(user.store, id)) {
                            throw notSubmittedError(message)
                        }
                        throw unknownOutcome(message)
                    }
                )
                await signAndExecute(writer, id)
                return reviewNetworks.forget(id)
            }
            // The ledger deduplicates by command id, and an already accepted
            // command is recorded as executed.
            case 'signed': {
                const writer = await writerForReview(user, transaction).catch(
                    (cause: unknown) => {
                        throw unknownOutcome(toError(cause).message)
                    }
                )
                const { context, store, sessionId } = writer
                const partyId = actingParty(transaction)!
                await settle(writer, id, () =>
                    connected(writer).execute(store, context, sessionId, {
                        transactionId: id,
                        partyId,
                    })
                )
                return reviewNetworks.forget(id)
            }
            case 'executed':
                return reviewNetworks.forget(id)
            case 'failed':
                throw unknownOutcome(
                    transaction.failureReason ?? 'it failed without a reason'
                )
            case 'awaiting-signature':
                throw unknownOutcome('it is waiting for its signature')
        }
    }

    /**
     * Re-reads the transaction after its expired review could not be
     * removed: another write may have moved it on.
     */
    async function afterFailedRemoval(
        { store }: SignedIn,
        transactionId: string
    ): Promise<Transaction> {
        let current: Transaction | undefined
        try {
            current = await store.getTransaction(transactionId)
        } catch (cause) {
            throw unknownOutcome(toError(cause).message)
        }
        if (!current) {
            throw notSubmittedError(
                'There is no prepared transfer with this id'
            )
        }
        if (current.status === 'pending') {
            throw unknownOutcome('the expired review could not be removed')
        }
        return current
    }

    async function discard(transactionId: string): Promise<void> {
        const { store } = await signedIn()
        if (typeof transactionId !== 'string' || transactionId === '') return
        if (claims.has(transactionId)) return
        claims.add(transactionId)
        try {
            const transaction = await store.getTransaction(transactionId)
            if (transaction?.origin !== EXTENSION_ORIGIN) return
            await removeReview(store, transactionId)
        } finally {
            claims.delete(transactionId)
        }
    }

    /**
     * Builds a command for `instrumentId` as `partyId`, then prepares, signs
     * and executes it.
     */
    async function write(
        partyId: PartyId,
        instrumentId: CreateTransferParams['instrumentId'],
        build: (sdk: TokenSdk, asset: AssetBody) => Promise<PreparedCommand>
    ): Promise<void> {
        await writeCommand(partyId, async (writer) => {
            const sdk = await sdkOn(writer.network, writer.context)
            return build(sdk, await findAsset(sdk, instrumentId))
        })
    }

    /**
     * Builds a command as `partyId`, then prepares, signs and executes it.
     * Nothing is submitted when `build` resolves to `null`.
     */
    async function writeCommand(
        partyId: PartyId,
        build: (writer: Writer) => Promise<PreparedCommand | null>
    ): Promise<void> {
        const prepared = await beforeSigning(async () => {
            const writer = await writerFor(partyId)
            const command = await build(writer)
            if (!command) return undefined
            return [
                writer,
                await prepareCommand(writer, partyId, command),
            ] as const
        })
        if (prepared) await signAndExecute(...prepared)
    }

    /** The Amulet SDK for the network. Throws without Amulet settings. */
    async function amuletSdkOn(
        network: Network,
        context: AuthContext,
        settings?: AmuletSettings
    ): Promise<AmuletSdk> {
        const amulet = settings ?? (await amuletSettings.forNetwork(network.id))
        if (!amulet) {
            throw new Error(`Amulet isn't set up for ${network.id}`)
        }
        return createAmuletSdk({
            network,
            accessToken: context.accessToken,
            amulet,
        })
    }

    const kindOf = (asset: AssetBody, settings: AmuletSettings | undefined) =>
        preapprovalKind(
            { id: asset.id, registryUrl: asset.registryUrl.href },
            settings?.registryUrl
        )

    /** `null` when scan has none; rejects when scan can't say. */
    async function amuletPreapproval(sdk: AmuletSdk, partyId: PartyId) {
        const preapproval = await sdk.amulet.preapproval.fetchQuick(partyId)
        // The SDK swallows scan's other errors as `undefined`.
        if (preapproval === undefined) {
            throw new Error("Couldn't read the Amulet preapproval from scan")
        }
        return preapproval
    }

    const ledgerOf = ({ network, context }: Writer) => ({
        network,
        accessToken: context.accessToken,
    })

    async function preapprovalStatus(
        partyId: PartyId
    ): Promise<PreapprovalStatus[]> {
        try {
            // As for the writes: the ownership check and the reads use the
            // extension session's network.
            const writer = await writerFor(partyId)
            const { network, context } = writer
            const settings = await amuletSettings.forNetwork(network.id)
            const sdk = await sdkOn(network, context)
            const assets = (await sdk.token.assets()).map((asset) => ({
                asset,
                kind: kindOf(asset, settings),
            }))
            const utilityAssets = assets
                .filter(({ kind }) => kind === 'utility')
                .map(({ asset }) => asset)
            const [amuletEnabled, utilityReads] = await Promise.all([
                assets.some(({ kind }) => kind === 'amulet')
                    ? amuletSdkOn(network, context, settings)
                          .then((amuletSdk) =>
                              amuletPreapproval(amuletSdk, partyId)
                          )
                          .then(
                              (preapproval) => ({
                                  enabled: preapproval !== null,
                              }),
                              (cause: unknown) => ({ cause })
                          )
                    : undefined,
                readUtilityPreapprovals(
                    partyId,
                    utilityAssets.map((asset) => ({
                        registryUrl: asset.registryUrl.href,
                        instrumentAdmin: asset.admin,
                        instrumentId: asset.id,
                    })),
                    {
                        list: () =>
                            utilityPreapprovals.list(ledgerOf(writer), partyId),
                        operator: utilityPreapprovals.operator,
                    }
                ),
            ])
            const statuses = assets.map(
                ({ asset, kind }): PreapprovalStatus => {
                    const row = {
                        key: preapprovalKey(
                            asset.registryUrl.href,
                            asset.admin,
                            asset.id
                        ),
                        kind,
                        registryPartyId: asset.admin,
                        instrumentId: asset.id,
                    }
                    const errorOf = (cause: unknown) => ({
                        ...row,
                        error: toError(cause, "Couldn't read the preapproval")
                            .message,
                    })
                    if (kind === 'amulet') {
                        return amuletEnabled && 'enabled' in amuletEnabled
                            ? { ...row, enabled: amuletEnabled.enabled }
                            : errorOf(amuletEnabled?.cause)
                    }
                    const read = utilityReads[utilityAssets.indexOf(asset)]!
                    if (read.status === 'rejected') return errorOf(read.reason)
                    const contract = read.value
                    return {
                        ...row,
                        enabled: contract !== null,
                        ...(contract &&
                            coversOtherInstruments(
                                contract.payload,
                                asset.id
                            ) && { coversOtherInstruments: true }),
                    }
                }
            )
            return await pendingTogglesOn(network.id).annotate(
                partyId,
                statuses
            )
        } catch (cause) {
            throw toError(cause, "Couldn't read the preapprovals")
        }
    }

    const PREAPPROVAL_KINDS: readonly unknown[] = [
        'amulet',
        'utility',
    ] satisfies PreapprovalKind[]

    /**
     * The instrument the page's row shows: listed by the network's registry
     * at `registryUrl`, and by it only once.
     */
    async function preapprovalAsset(
        sdk: TokenSdk,
        { registryPartyId, instrumentId, registryUrl }: PreapprovalParams
    ): Promise<AssetBody> {
        // Messaging doesn't check types.
        if (typeof registryUrl !== 'string' || registryUrl === '') {
            throw new Error('A registry URL is required')
        }
        const wanted = normalizeRegistryUrl(registryUrl)
        const matches = (await sdk.token.assets()).filter(
            (asset) =>
                asset.admin === registryPartyId &&
                asset.id === instrumentId &&
                normalizeRegistryUrl(asset.registryUrl.href) === wanted
        )
        if (matches.length === 0) {
            throw new Error(
                `Instrument ${instrumentId} of ${registryPartyId} is not in the network's registries at ${wanted}`
            )
        }
        if (matches.length > 1) {
            throw new Error(
                `${wanted} lists instrument ${instrumentId} of ${registryPartyId} more than once`
            )
        }
        return matches[0]!
    }

    /**
     * Turns a preapproval on or off once the instrument is in the
     * network's registries, of the kind the page says. From before it is
     * prepared, the status says it is pending until a read shows it, unless
     * it turns out not to have been submitted.
     */
    const writePreapproval =
        (enabled: boolean) =>
        async (params: PreapprovalParams): Promise<void> => {
            const { partyId, kind, registryPartyId, instrumentId } =
                paramsOf(params)
            let recorded: { networkId: string; key: string } | undefined
            // Already in the wanted state, so nothing is submitted.
            let unchanged = false
            const none = () => {
                unchanged = true
                return null
            }
            try {
                await writeCommand(partyId, async (writer) => {
                    // Messaging doesn't check types.
                    if (!PREAPPROVAL_KINDS.includes(kind)) {
                        throw new Error(
                            'The preapproval kind must be amulet or utility'
                        )
                    }
                    const { network, context } = writer
                    const settings = await amuletSettings.forNetwork(network.id)
                    const asset = await preapprovalAsset(
                        await sdkOn(network, context),
                        params
                    )
                    if (kindOf(asset, settings) !== kind) {
                        throw new Error(
                            kind === 'amulet'
                                ? `Instrument ${instrumentId} of ${registryPartyId} isn't Amulet from the network's Amulet registry`
                                : `Instrument ${instrumentId} of ${registryPartyId} is Amulet, which the validator preapproves`
                        )
                    }
                    // Before the write, so that a page that reads meanwhile,
                    // or opens after, waits for it. A failed save stops the
                    // write before anything is submitted.
                    const key = preapprovalKey(
                        asset.registryUrl.href,
                        asset.admin,
                        asset.id
                    )
                    recorded = { networkId: network.id, key }
                    await pendingTogglesOn(network.id).record(
                        partyId,
                        key,
                        enabled
                    )
                    if (kind === 'amulet') {
                        const sdk = await amuletSdkOn(
                            network,
                            context,
                            settings
                        )
                        const current = await amuletPreapproval(sdk, partyId)
                        if (enabled) {
                            if (current) return none()
                            const create =
                                await sdk.amulet.preapproval.command.create({
                                    parties: { receiver: partyId },
                                })
                            return [create, []]
                        }
                        return current
                            ? [
                                  amuletPreapprovalCancelCommand(
                                      current.contract,
                                      partyId
                                  ),
                                  [],
                              ]
                            : none()
                    }
                    const args = {
                        receiver: partyId,
                        // Asked afresh: the registry is the network's own.
                        operator: await utilityPreapprovals.operator(
                            asset.registryUrl.href
                        ),
                        instrumentAdmin: asset.admin,
                        instrumentId: asset.id,
                    }
                    const contract = findUtilityPreapproval(
                        await utilityPreapprovals.list(
                            ledgerOf(writer),
                            partyId
                        ),
                        args
                    )
                    if (enabled) {
                        return contract
                            ? none()
                            : [utilityPreapprovalCreateCommand(args), []]
                    }
                    return contract
                        ? [
                              utilityPreapprovalWithdrawCommand(
                                  contract,
                                  asset.id,
                                  partyId
                              ),
                              [],
                          ]
                        : none()
                })
                if (unchanged && recorded) {
                    await pendingTogglesOn(recorded.networkId)
                        .forget(partyId, recorded.key)
                        .catch(() => {})
                }
            } catch (cause) {
                if (recorded && isNotSubmitted(cause)) {
                    await pendingTogglesOn(recorded.networkId)
                        .forget(partyId, recorded.key)
                        .catch(() => {})
                }
                throw cause
            }
        }

    async function tap(params: TapParams): Promise<void> {
        const { partyId, amount: rawAmount } = paramsOf(params)
        // The forms trim it too.
        const amount = typeof rawAmount === 'string' ? rawAmount.trim() : ''
        await writeCommand(partyId, async ({ network, context }) => {
            // Messaging doesn't check types.
            const amountError = amount
                ? tapAmountError(amount)
                : 'Amount is required'
            if (amountError) throw new Error(amountError)
            const sdk = await amuletSdkOn(network, context)
            if (!(await sdk.amulet.isDevNet())) {
                throw new Error(
                    `${network.id} isn't a DevNet, so it has no tap`
                )
            }
            return sdk.amulet.tap(partyId, amount)
        })
    }

    /** The extension session's network and its Amulet settings. */
    async function amuletSettingsOf(user: SignedIn) {
        const { network } = await sessionNetwork(user)
        return {
            network,
            settings: await amuletSettings.forNetwork(network.id),
        }
    }

    async function isDevNet(): Promise<boolean> {
        try {
            const user = await signedIn()
            const { network, settings } = await amuletSettingsOf(user)
            if (!settings) return false
            const sdk = await amuletSdkOn(network, user.context, settings)
            return await sdk.amulet.isDevNet()
        } catch (cause) {
            throw toError(cause, "Couldn't ask scan whether this is a DevNet")
        }
    }

    const exercise =
        (choice: 'accept' | 'reject' | 'withdraw') =>
        async (params: TransferChoiceParams): Promise<void> => {
            const { partyId, contractId, instrumentId, version } =
                paramsOf(params)
            await write(partyId, instrumentId, (sdk, { registryUrl }) =>
                version === 'v2'
                    ? sdk.token.v2.transfer[choice](
                          contractId,
                          [partyId],
                          registryUrl
                      )
                    : sdk.token.v1.transfer[choice]({
                          transferInstructionCid: contractId,
                          registryUrl,
                      })
            )
        }

    async function createAllocation(
        params: CreateAllocationParams
    ): Promise<void> {
        const { partyId, allocationSpecification } = paramsOf(params)
        // Messaging doesn't check types.
        const leg = allocationSpecification?.transferLeg
        if (typeof partyId !== 'string' || leg?.sender !== partyId) {
            throw notSubmittedError(
                `Party ${String(partyId)} doesn't send this transfer leg`
            )
        }
        await write(partyId, leg.instrumentId, (sdk, asset) =>
            sdk.token.v1.allocation.instruction.create({
                allocationSpecification,
                asset,
            })
        )
    }

    async function historyPage(
        params: TransactionHistoryPageParams
    ): Promise<TransactionHistoryPage> {
        try {
            // Messaging doesn't check types, so check the values here.
            const partyId = params?.partyId
            const endInclusive = params?.endInclusive
            if (
                endInclusive !== undefined &&
                !(Number.isSafeInteger(endInclusive) && endInclusive >= 0)
            ) {
                throw new Error('endInclusive must be a non-negative integer')
            }
            // As for the writes: the ownership check and the read use the
            // extension session's network.
            const { context, network } = await writerFor(partyId)
            return await fetchHistoryPage({
                network,
                accessToken: context.accessToken,
                partyId,
                endInclusive,
            })
        } catch (cause) {
            throw toError(cause, "Couldn't read the transaction history")
        }
    }

    return {
        token: {
            async instruments() {
                const { store } = await signedIn()
                const network = await store.getCurrentNetwork()
                const urls = await registries.forNetwork(network.id)
                const lists = await Promise.all(urls.map(registryInstruments))
                return lists.flat()
            },
            registries: {
                async list() {
                    const networkId = await currentNetworkId()
                    const urls = await registries.forNetwork(networkId)
                    return {
                        networkId,
                        registries: await Promise.all(urls.map(registryEntry)),
                    }
                },
                add: (networkId, url) =>
                    writeRegistries(networkId, () =>
                        addRegistry(networkId, url)
                    ),
                remove: (networkId, url) =>
                    writeRegistries(networkId, async () => {
                        if (typeof url !== 'string' || url === '') {
                            throw new Error('A registry URL is required')
                        }
                        await registries.remove(networkId, url)
                    }),
                restoreDefaults: (networkId) =>
                    writeRegistries(networkId, () =>
                        restoreDefaultRegistries(networkId)
                    ),
            },
            transfer: {
                prepare,
                submit,
                discard,
                withdraw: exercise('withdraw'),
                accept: exercise('accept'),
                reject: exercise('reject'),
            },
            allocation: {
                create: createAllocation,
                async withdraw(params) {
                    const { partyId, contractId, instrumentId } =
                        paramsOf(params)
                    await write(partyId, instrumentId, (sdk, asset) =>
                        sdk.token.v1.allocation.withdraw({
                            allocationCid: contractId,
                            asset,
                        })
                    )
                },
            },
            history: { page: historyPage },
            v1: {
                utxos: {
                    async list(params) {
                        const sdk = await sdkForParty(params?.partyId)
                        return sdk.token.v1.utxos.list(holdingsParams(params))
                    },
                },
                transfer: {
                    async pending(partyId) {
                        const sdk = await sdkForParty(partyId)
                        return sdk.token.v1.transfer.pending(partyId)
                    },
                },
                allocation: {
                    async pending(partyId) {
                        const sdk = await sdkForParty(partyId)
                        return sdk.token.v1.allocation.pending(partyId)
                    },
                    request: {
                        async pending(partyId) {
                            const sdk = await sdkForParty(partyId)
                            return sdk.token.v1.allocation.request.pending(
                                partyId
                            )
                        },
                    },
                },
            },
            v2: {
                utxos: {
                    async list(params) {
                        const sdk = await sdkForParty(params?.partyId)
                        return sdk.token.v2.utxos.list(holdingsParams(params))
                    },
                },
                transfer: {
                    async pending(partyId) {
                        const sdk = await sdkForParty(partyId)
                        return sdk.token.v2.transfer.pending(partyId)
                    },
                },
            },
        },
        amulet: {
            async registryUrl() {
                const { settings } = await amuletSettingsOf(await signedIn())
                return settings?.registryUrl ?? null
            },
            isDevNet,
            tap,
            preapproval: {
                status: preapprovalStatus,
                enable: writePreapproval(true),
                disable: writePreapproval(false),
            },
        },
    }
}
