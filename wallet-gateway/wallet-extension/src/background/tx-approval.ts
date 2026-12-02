// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { providerErrors, rpcErrors } from '@canton-network/core-rpc-errors'
import { hashPreparedTransaction } from '@canton-network/core-tx-hashing'
import type { AuthContext } from '@canton-network/core-wallet-auth'
import {
    type INotificationService,
    LOGOUT_EVENT,
} from '@canton-network/core-wallet-services'
import type { Transaction } from '@canton-network/core-wallet-store'
import { browser, type Browser } from 'wxt/browser'
import { storage } from 'wxt/utils/storage'

import { logger } from '@/shared/logger.ts'
import { txApprovalPortId, type TxApprovalPortMessage } from '@/shared/ports.ts'

import type { AuthContextChanges, AuthContextStore } from './auth-context.ts'
import type {
    TxChangedExecutedEvent,
    TxChangedExecutedPayload,
    TxChangedFailedEvent,
    TxChangedPendingEvent,
} from './controllers/dapp/rpc-gen/typings.ts'
import {
    HASHING_SCHEME,
    type TransactionSubmitter,
} from './controllers/user/transactions.ts'
import { rejected, sessionEnded, siteDisconnected } from './errors.ts'
import type { KeepAlive } from './keep-alive.ts'
import { siteNotifier, type SitePorts } from './notifications.ts'
import type { PagePresence, RequestTab } from './page-presence.ts'
import type { SessionCheck } from './session-check.ts'
import type { ApprovedSiteStore } from './store/approved-sites.ts'
import type { ExtensionStore, WalletStore } from './store/index.ts'
import { DEFAULT_POPUP, openTabPopup, type TabIcons } from './tab-icon.ts'
import { isTrustedSender } from './trusted-service.ts'
import { type Vault, VaultLockedError } from './vault/index.ts'

/**
 * How long a transaction waits for the user, counted from the dApp's
 * request. Chrome may stop a service worker whose event has run for 5
 * minutes, which would drop a `prepareExecuteAndWait` without an answer, so
 * this stays under that.
 */
export const TX_APPROVAL_TIMEOUT_MS = 4 * 60 * 1000

export interface TxApprovalRequest {
    transactionId: string
    commandId: string
    /** The session that asked, whose notifier reports the transaction. */
    sessionId: string
    /** The user who asked, whose store holds the transaction. */
    auth: AuthContext
    /** Who approved the site, see `sitePrincipal`. */
    principal: string
    origin: string
    tab: RequestTab | undefined
    /** When the dApp's request arrived, from which the timeout counts. */
    receivedAt: number
}

export interface TxApproval {
    /**
     * Resolves with the `executed` event, or rejects with the error the
     * prompt ended with: 4001 when the user rejects, it times out, the tab
     * closes or the page that asked unloads, 4100 when the vault locks, the
     * session ends or the site disconnects, -32003 when the ledger or signing rejects it or it
     * doesn't match its hash, and
     * -32603 when the outcome of an approved transaction is unknown.
     */
    outcome: Promise<TxChangedExecutedEvent>
    /**
     * Call once the transaction is stored as `pending`. Reports it pending
     * and prompts on the tab, or rejects with the error the prompt ended
     * with in the meantime.
     */
    prompt(): Promise<void>
    /** The transaction couldn't be prepared or stored. */
    abort(error: unknown): void
}

export type TxApprovalDetail = {
    id: string
    commandId: string
    origin: string
    /** The first acting party, which `prepareExecute` checked is the user's. */
    partyId: string | undefined
    preparedTransaction: string
    preparedTransactionHash: string
    createdAt?: string
}

// A type, not an interface, so it fits `requireUnlocked`'s index signature.
export type TxApprovalService = {
    /** Null once the transaction no longer waits for the user. */
    get(id: string): Promise<TxApprovalDetail | null>
    /**
     * Rejects, or signs and executes, a waiting transaction. Throws when it
     * no longer waits for the user, or approving it failed.
     */
    decide(id: string, approved: boolean): Promise<void>
}

export interface TxApprovals {
    /**
     * Starts the prompt for a dApp request, before the transaction is
     * prepared. Throws when the page that asked has gone, or a transaction
     * with the same session and command ID is still in progress.
     */
    begin(request: TxApprovalRequest): TxApproval
    /**
     * Whether a prompt is in progress for the transaction, answered or not.
     * Only its `service.decide` may then sign or delete it.
     */
    hasPrompt(transactionId: string): boolean
    /**
     * Ends the prompts of a site the principal no longer approves. Resolves
     * once their `failed` events are sent.
     */
    endSite(principal: string, origin: string): Promise<void>
    service: TxApprovalService
}

export interface TxApprovalsOptions {
    vault: Pick<Vault, 'ready' | 'status' | 'onLock' | 'onUnlock'>
    authContext: AuthContextChanges & Pick<AuthContextStore, 'load'>
    presence: Pick<PagePresence, 'onEnd'>
    tabIcons: TabIcons
    keepAlive: KeepAlive
    isCurrent: SessionCheck
    sites: Pick<ApprovedSiteStore, 'isApproved'>
    notificationService: INotificationService
    sitePorts: Pick<SitePorts, 'send'>
    /** The wallet store, not yet scoped to a user. */
    getStore: () => Promise<WalletStore>
    submitter: Pick<TransactionSubmitter, 'sign' | 'execute'>
    timeoutMs?: number
}

interface Prompt extends TxApprovalRequest {
    /**
     * `preparing` until the transaction is stored, `waiting` for the user,
     * then `deciding` once the user answered. No other ending can then
     * claim it, but one that comes before the signing starts refuses it.
     */
    state: 'preparing' | 'waiting' | 'deciding'
    outcome: Promise<TxChangedExecutedEvent>
    ended: boolean
    /** An ending that came while `deciding`, which refuses the signing. */
    stale?: CodedError
    /** Ends the prompt's hold on the service worker. */
    releaseWorker: () => void
    /** The clean-up of a cancellation, which later cancellations wait for. */
    cancelling?: Promise<void>
    resolve: (event: TxChangedExecutedEvent) => void
    reject: (error: unknown) => void
    stop: () => void
    /** The open approval pages, which close when their port disconnects. */
    ports: Set<Browser.runtime.Port>
}

/** The error a prompt ends with, also sent in its `failed` event. */
type CodedError = Error & { code: number }

const pageGone = () =>
    rejected('The page that asked for the transaction was closed or reloaded')

const sessionGone = () => sessionEnded('the transaction')

const notWaiting = () =>
    new Error('This transaction is no longer waiting for approval')

const approvalPopup = (transactionId: string) =>
    `${DEFAULT_POPUP}#/approve-transaction?id=${encodeURIComponent(transactionId)}`

const orphaned = () =>
    rejected('The transaction approval ended when the wallet restarted')

/**
 * The session that asked for a stored transaction, kept outside its payload,
 * which dApps and the user API see. Session storage outlives a worker
 * restart, so the clean-up after one can report the transaction failed to
 * that session. A prompt that ended while locked forgets it once reported,
 * so the clean-up at the next unlock doesn't report it again.
 */
const sessionKey = (transactionId: string) =>
    `session:txSession:${transactionId}` as const

async function recordSession(
    transactionId: string,
    sessionId: string
): Promise<void> {
    try {
        await storage.setItem(sessionKey(transactionId), sessionId)
    } catch (error) {
        logger.error('Failed to record the session of {id}: {error}', {
            id: transactionId,
            error,
        })
    }
}

async function recordedSession(
    transactionId: string
): Promise<string | undefined> {
    const sessionId = await storage.getItem<unknown>(sessionKey(transactionId))
    return typeof sessionId === 'string' ? sessionId : undefined
}

function forgetSession(transactionId: string): Promise<void> {
    return storage.removeItem(sessionKey(transactionId)).catch((error) => {
        logger.error('Failed to forget the session of {id}: {error}', {
            id: transactionId,
            error,
        })
    })
}

function actingParty(transaction: Transaction): string | undefined {
    const actAs = (transaction.payload as { actAs?: unknown } | undefined)
        ?.actAs
    return Array.isArray(actAs) && typeof actAs[0] === 'string'
        ? actAs[0]
        : undefined
}

interface TxChangedSite {
    id: string
    origin: string | null
}

const siteOf = ({ transactionId, origin }: Prompt): TxChangedSite => ({
    id: transactionId,
    origin,
})

const messageOf = (error: unknown) =>
    error instanceof Error ? error.message : String(error)

/**
 * Keeps the transactions that wait for the user's approval in memory. A
 * service worker restart drops them, along with the dApp requests that wait
 * for them; their stored transactions are deleted at the next unlock. Must
 * be created synchronously during background start-up, as it adds port and
 * tab listeners.
 *
 * Only `service.decide` signs a transaction, and only while its prompt
 * waits for the user. Any other ending deletes it while it is still
 * pending and reports it `failed`.
 */
export function createTxApprovals({
    vault,
    authContext,
    presence,
    tabIcons,
    keepAlive,
    isCurrent,
    sites,
    notificationService,
    sitePorts,
    getStore,
    submitter,
    timeoutMs = TX_APPROVAL_TIMEOUT_MS,
}: TxApprovalsOptions): TxApprovals {
    // Every prompt by transaction ID, from `begin` until its cleanup has
    // reported. This reserves its session and command ID meanwhile.
    const prompts = new Map<string, Prompt>()
    // The waiting prompts of each tab, oldest first.
    const byTab = new Map<number, Prompt[]>()

    const storeOf = async (prompt: Prompt): Promise<ExtensionStore> =>
        (await getStore()).withAuthContext(prompt.auth)

    function showTab(tabId: number): Promise<void> {
        const shown = byTab.get(tabId) ?? []
        const newest = shown.at(-1)
        return tabIcons.set(
            tabId,
            'transaction',
            newest && {
                popup: approvalPopup(newest.transactionId),
                badge: String(shown.length),
            }
        )
    }

    function untrack(prompt: Prompt): void {
        if (!prompt.tab) return
        const { tabId } = prompt.tab
        const shown = byTab.get(tabId)
        if (!shown?.includes(prompt)) return
        const rest = shown.filter((other) => other !== prompt)
        if (rest.length) byTab.set(tabId, rest)
        else byTab.delete(tabId)
        void showTab(tabId)
    }

    /** Ends the reservation of a prompt whose clean-up has finished. */
    async function release(prompt: Prompt): Promise<void> {
        prompt.releaseWorker()
        if (prompts.get(prompt.transactionId) !== prompt) return
        prompts.delete(prompt.transactionId)
        await forgetSession(prompt.transactionId)
    }

    function emitFailed(
        sessionId: string,
        commandId: string,
        site: TxChangedSite,
        error: CodedError
    ): void {
        siteNotifier(sitePorts, site.origin, sessionId).emit('txChanged', {
            status: 'failed',
            commandId,
            error: { code: error.code, message: error.message },
            ...site,
        } satisfies TxChangedFailedEvent & TxChangedSite)
    }

    /**
     * Deletes the transaction if it is still pending, and reports it
     * `failed` with `error`, if any. While the vault is locked it is left
     * for the clean-up at the next unlock: nothing can sign it meanwhile.
     */
    async function discard(
        prompt: Prompt,
        error: CodedError | undefined
    ): Promise<void> {
        try {
            const store = await storeOf(prompt)
            await store.removePendingTransaction(prompt.transactionId)
        } catch (cause) {
            if (!(cause instanceof VaultLockedError)) {
                logger.error('Failed to delete transaction {id}: {cause}', {
                    id: prompt.transactionId,
                    cause,
                })
            }
        }
        if (error) {
            emitFailed(
                prompt.sessionId,
                prompt.commandId,
                siteOf(prompt),
                error
            )
        }
    }

    /** Tells the open approval pages why the prompt ended, and closes them. */
    function closePages(prompt: Prompt, error: CodedError): void {
        const message: TxApprovalPortMessage = {
            ended: { code: error.code, message: error.message },
        }
        for (const port of prompt.ports) {
            try {
                port.postMessage(message)
            } catch {
                // The page closed in the meantime.
            }
            port.disconnect()
        }
        prompt.ports.clear()
    }

    /**
     * Ends a prompt the user hasn't answered. One still being prepared is
     * cleaned up by `prompt` or `abort`. One the user answered keeps the
     * error, which refuses it unless its signing has started.
     */
    async function cancel(prompt: Prompt, error: CodedError): Promise<void> {
        if (prompt.cancelling) return prompt.cancelling
        if (prompt.ended) return
        if (prompt.state === 'deciding') {
            prompt.stale ??= error
            return
        }
        prompt.reject(error)
        if (prompt.state !== 'waiting') return
        untrack(prompt)
        closePages(prompt, error)
        prompt.cancelling = discard(prompt, error).finally(() =>
            release(prompt)
        )
        return prompt.cancelling
    }

    async function cancelAll(
        error: () => CodedError,
        matches: (prompt: Prompt) => boolean = () => true
    ): Promise<void> {
        const ending = [...prompts.values()]
            .filter(matches)
            .map((prompt) => cancel(prompt, error()))
        await Promise.all(ending)
    }

    /**
     * Deletes the pending transactions no prompt is in progress for: their
     * prompt ended while the vault was locked, or with a worker that has
     * since stopped. Signed ones are left. Reports those of the current
     * session failed, as its dApps may still wait for them.
     */
    async function removeOrphans(): Promise<void> {
        try {
            const context = await authContext.load()
            if (!context) return
            const store = (await getStore()).withAuthContext(context)
            const session = await store.getSession(context.accessToken)
            const orphans = (await store.listAllPendingTransactions()).filter(
                ({ id, status }) => status === 'pending' && !prompts.has(id)
            )
            // A later one may be signed while an earlier one is deleted.
            for (const transaction of orphans) {
                const { id, commandId, origin } = transaction
                if (prompts.has(id)) continue
                if (!(await store.removePendingTransaction(id))) continue
                const sessionId = await recordedSession(id)
                await forgetSession(id)
                if (session && sessionId === session.id) {
                    emitFailed(sessionId, commandId, { id, origin }, orphaned())
                }
            }
        } catch (error) {
            if (error instanceof VaultLockedError) return
            logger.error('Failed to delete orphaned transactions: {error}', {
                error,
            })
        }
    }

    vault.onUnlock(() => void removeOrphans())
    void vault.ready.then(() => {
        if (vault.status() === 'unlocked') return removeOrphans()
    })

    vault.onLock(
        () =>
            void cancelAll(() =>
                providerErrors.unauthorized({ message: 'Wallet is locked' })
            )
    )

    // Sign-out, another account or a new token.
    authContext.onChange(
        (context) =>
            void cancelAll(
                sessionGone,
                (prompt) => prompt.auth.accessToken !== context?.accessToken
            )
    )

    browser.runtime.onConnect.addListener((port) => {
        const id = txApprovalPortId(port.name)
        if (id === undefined) return
        // A content script could otherwise cancel a prompt.
        if (port.sender === undefined || !isTrustedSender(port.sender)) {
            port.disconnect()
            return
        }
        const prompt = prompts.get(id)
        if (prompt?.state !== 'waiting' || prompt.ended) {
            port.disconnect()
            return
        }
        prompt.ports.add(port)
        port.onDisconnect.addListener(() => prompt.ports.delete(port))
    })

    browser.tabs.onRemoved.addListener((tabId) => {
        // Nothing left to restore on a closed tab.
        byTab.delete(tabId)
        void cancelAll(
            () => rejected('The tab that asked for the transaction was closed'),
            (prompt) => prompt.tab?.tabId === tabId
        )
    })

    presence.onEnd(
        (connection) =>
            void cancelAll(
                pageGone,
                (prompt) => prompt.tab?.connection === connection
            )
    )

    async function show(prompt: Prompt): Promise<void> {
        await recordSession(prompt.transactionId, prompt.sessionId)
        // The user may have signed out or switched accounts while the
        // transaction was prepared.
        const current = await isCurrent(
            prompt.auth.accessToken,
            prompt.sessionId
        ).catch(() => false)
        if (!current) void cancel(prompt, sessionGone())
        if (prompt.ended) {
            // Not reported pending yet, so the dApp's request is the only
            // one to tell.
            await discard(prompt, undefined)
            await release(prompt)
            await prompt.outcome
            return
        }
        prompt.state = 'waiting'
        siteNotifier(sitePorts, prompt.origin, prompt.sessionId).emit(
            'txChanged',
            {
                status: 'pending',
                commandId: prompt.commandId,
                ...siteOf(prompt),
            } satisfies TxChangedPendingEvent & TxChangedSite
        )
        const { tabId, windowId } = prompt.tab!
        byTab.set(tabId, [...(byTab.get(tabId) ?? []), prompt])
        void showTab(tabId).then(() => {
            if (prompt.ended || prompt.state !== 'waiting') return
            return openTabPopup(tabId, windowId)
        })
    }

    /**
     * The error an approved transaction that didn't execute ends with. A
     * signed one may still reach the ledger, so its outcome is unknown.
     * Either way the dApp hears of it, as `prepareExecute` doesn't wait.
     */
    async function failureOf(
        prompt: Prompt,
        cause: unknown
    ): Promise<CodedError> {
        let status: Transaction['status'] | undefined
        try {
            const store = await storeOf(prompt)
            status = (await store.getTransaction(prompt.transactionId))?.status
        } catch {
            // Unknown, as below.
        }
        const message = messageOf(cause)
        switch (status) {
            case 'pending': {
                const error = rpcErrors.transactionRejected({ message })
                await discard(prompt, error)
                return error
            }
            case 'failed':
                // The transaction service reported it failed.
                return rpcErrors.transactionRejected({ message })
            default: {
                // Nothing retries it, so this is the last the dApp hears.
                const error = rpcErrors.internal({
                    message: `The outcome of the transaction is unknown: ${message}`,
                })
                emitFailed(
                    prompt.sessionId,
                    prompt.commandId,
                    siteOf(prompt),
                    error
                )
                return error
            }
        }
    }

    /**
     * Why a prompt the user answered may no longer be signed, if it may
     * not: an ending that came while it was decided, or a session or site
     * approval that is gone.
     */
    async function refusalOf(prompt: Prompt): Promise<CodedError | undefined> {
        if (prompt.stale) return prompt.stale
        const current = await isCurrent(
            prompt.auth.accessToken,
            prompt.sessionId
        ).catch(() => false)
        if (!current) return sessionGone()
        const approved = await sites
            .isApproved(prompt.principal, prompt.origin)
            .catch(() => false)
        if (!approved) return siteDisconnected()
        // It may have come during the checks.
        return prompt.stale
    }

    async function approve(
        prompt: Prompt
    ): Promise<TxChangedExecutedEvent | CodedError> {
        const { transactionId, auth, sessionId } = prompt
        let store: ExtensionStore
        let params: { transactionId: string; partyId: string }
        try {
            store = await storeOf(prompt)
            const transaction = await store.getTransaction(transactionId)
            const partyId = transaction && actingParty(transaction)
            if (!transaction || !partyId) {
                throw new Error('The transaction has no acting party')
            }
            // Signing covers the hash only, so it must be the hash of the
            // transaction the user saw.
            const hash = await hashPreparedTransaction(
                transaction.preparedTransaction,
                { hashingScheme: HASHING_SCHEME }
            )
            if (hash.toBase64() !== transaction.preparedTransactionHash) {
                throw new Error(
                    'The prepared transaction does not match its hash, so it was not signed'
                )
            }
            params = { transactionId, partyId }
        } catch (cause) {
            return failureOf(prompt, cause)
        }
        // The last point at which the page, the session and the site's
        // approval must all still hold. Signing can't be taken back.
        const refusal = await refusalOf(prompt)
        if (refusal) {
            await discard(prompt, refusal)
            return refusal
        }
        try {
            const signed = await submitter.sign(store, auth, sessionId, params)
            if (signed.status !== 'signed') {
                throw new Error(`Signing returned status ${signed.status}`)
            }
            // The transaction service returns the payload of its `executed`
            // event, under a looser type.
            const payload = (await submitter.execute(
                store,
                auth,
                sessionId,
                params
            )) as TxChangedExecutedPayload
            return { status: 'executed', commandId: prompt.commandId, payload }
        } catch (cause) {
            return failureOf(prompt, cause)
        }
    }

    function begin(request: TxApprovalRequest): TxApproval {
        const { transactionId, commandId, sessionId, tab, receivedAt } = request
        // A dApp's `txChanged` listener can't tell two of them apart.
        for (const other of prompts.values()) {
            if (
                other.sessionId === sessionId &&
                other.commandId === commandId
            ) {
                throw rpcErrors.invalidParams({
                    message: `A transaction with command ID ${commandId} is already in progress`,
                })
            }
        }
        if (!tab?.connection?.live) throw pageGone()

        const {
            promise: outcome,
            resolve,
            reject,
        } = Promise.withResolvers<TxChangedExecutedEvent>()
        // `prepareExecute` doesn't wait for it.
        outcome.catch(() => {})
        const timer = setTimeout(
            () => {
                // The user answered in time.
                if (prompt.state === 'deciding') return
                void cancel(
                    prompt,
                    rejected('The transaction approval timed out')
                )
            },
            Math.max(0, receivedAt + timeoutMs - Date.now())
        )
        // A replaced session logs out with the same token.
        const notifier = notificationService.getNotifier(sessionId)
        const onLogout = () => void cancel(prompt, sessionGone())
        notifier.on(LOGOUT_EVENT, onLogout)

        const prompt: Prompt = {
            ...request,
            state: 'preparing',
            outcome,
            ended: false,
            // From the request until its clean-up, signing included.
            releaseWorker: keepAlive.hold(),
            stop: () => {
                clearTimeout(timer)
                notifier.removeListener(LOGOUT_EVENT, onLogout)
            },
            resolve: (event) => {
                if (prompt.ended) return
                prompt.ended = true
                prompt.stop()
                resolve(event)
            },
            reject: (error) => {
                if (prompt.ended) return
                prompt.ended = true
                prompt.stop()
                reject(error)
            },
            ports: new Set(),
        }
        prompts.set(transactionId, prompt)

        return {
            outcome,
            prompt: () => show(prompt),
            abort(error) {
                prompt.reject(error)
                void release(prompt)
            },
        }
    }

    return {
        begin,
        hasPrompt: (transactionId) => prompts.has(transactionId),
        endSite: (principal, origin) =>
            cancelAll(
                siteDisconnected,
                (prompt) =>
                    prompt.principal === principal && prompt.origin === origin
            ),
        service: {
            async get(id) {
                const prompt = prompts.get(id)
                if (prompt?.state !== 'waiting' || prompt.ended) return null
                const store = await storeOf(prompt)
                const transaction = await store.getTransaction(id)
                if (transaction?.status !== 'pending') return null
                return {
                    id,
                    commandId: prompt.commandId,
                    origin: prompt.origin,
                    partyId: actingParty(transaction),
                    preparedTransaction: transaction.preparedTransaction,
                    preparedTransactionHash:
                        transaction.preparedTransactionHash,
                    ...(transaction.createdAt && {
                        createdAt: transaction.createdAt.toISOString(),
                    }),
                }
            },
            async decide(id, approved) {
                const prompt = prompts.get(id)
                if (prompt?.state !== 'waiting' || prompt.ended) {
                    throw notWaiting()
                }
                // Claimed: no timeout or second answer can end it from here
                // on, and other endings only refuse it, see `cancel`.
                prompt.state = 'deciding'
                untrack(prompt)
                try {
                    // oxlint-disable-next-line typescript/no-unnecessary-boolean-literal-compare -- only accept an explicit true across the RPC boundary
                    if (approved !== true) {
                        const refusal = await refusalOf(prompt)
                        const error =
                            refusal ?? rejected('Rejected by the user')
                        await discard(prompt, error)
                        prompt.reject(error)
                        if (refusal) throw refusal
                        return
                    }
                    const result = await approve(prompt)
                    if (result instanceof Error) {
                        prompt.reject(result)
                        throw result
                    }
                    prompt.resolve(result)
                } finally {
                    await release(prompt)
                }
            },
        },
    }
}
