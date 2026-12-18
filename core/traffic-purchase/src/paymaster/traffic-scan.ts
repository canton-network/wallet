// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * A reference traffic-crediting scan: follows a paymaster's update stream for
 * `TrafficCreditReporter_PublishCredit` exercises and applies each one to the
 * participant's traffic accounts. It stands in for the participant TEA.
 *
 * Only exercises the paymaster authorized are credited. The interface lets any
 * implementer name the paymaster as an observer, and an exercise the paymaster
 * merely witnessed is not a paid purchase.
 */
import type {
    AbstractLedgerProvider,
    Ops,
} from '@canton-network/core-provider-ledger'
import type { PartyId } from '@canton-network/core-types'
import { TrafficCreditReporter } from '@daml.js/canton-api-traffic-credit-v1-1.0.0/lib/Canton/Api/Traffic/CreditV1/module.js'
import { z } from 'zod'

type Update = NonNullable<
    Ops.PostV2Updates['ledgerApi']['result'][number]['update']
>
type TransactionEvent = Extract<
    Update,
    { Transaction: unknown }
>['Transaction']['value']['events'][number]
type ExercisedEvent = Extract<
    TransactionEvent,
    { ExercisedEvent: unknown }
>['ExercisedEvent']

const PUBLISH_CREDIT_CHOICE = 'TrafficCreditReporter_PublishCredit'
const POLL_IDLE_TIMEOUT_MS = 500
const POLL_PAGE_SIZE = 100
const DEFAULT_WAIT_FOR_CREDIT_TIMEOUT_MS = 60_000

/** The Ledger API encodes a Daml `Int` as a string. */
const publishCreditArgument = z.object({
    accountId: z.string().min(1),
    trafficAmount: z
        .union([z.string(), z.number()])
        .transform(Number)
        .pipe(z.number().int().positive()),
})

/** A credit this scan applied, and the account balance after it. */
export type AppliedCredit = {
    accountId: string
    /** The exercise's `trafficAmount`. */
    balanceDelta: number
    balance: number
    /** `<offset>:<nodeId>` of the exercise; makes re-applying it a no-op. */
    deduplicationId: string
}

/** A paymaster-authorized exercise this scan could not credit. */
export type SkippedCredit = {
    /** `<offset>:<nodeId>` of the exercise. */
    deduplicationId: string
    contractId: string
    reason: string
}

export type TrafficScanOptions = {
    /** Reads updates as the paymaster. */
    ledger: AbstractLedgerProvider
    /** Usually the wallet SDK's admin `sdk.traffic`. */
    traffic: {
        topUpTraffic(params: {
            accountId: string
            balanceDelta: number
            deduplicationId: string
        }): Promise<{ balance: number }>
    }
    paymaster: PartyId
    /** Offset to resume after. Defaults to the current ledger end. */
    beginExclusive?: number | undefined
    /**
     * Called once every update up to `offset` has been applied. Persist it and
     * pass it back as `beginExclusive` to resume without losing credits.
     */
    onOffset?: ((offset: number) => void | Promise<void>) | undefined
    onCredit?: ((credit: AppliedCredit) => void) | undefined
    /** Called for each exercise skipped because its argument is malformed. */
    onSkipped?: ((skipped: SkippedCredit) => void) | undefined
}

type Waiter = {
    resolve: (credit: AppliedCredit) => void
    reject: (error: unknown) => void
}

export class TrafficScan {
    private readonly aborter = new AbortController()
    private readonly credited = new Map<string, AppliedCredit>()
    private readonly waiters = new Map<string, Waiter[]>()
    private failure: unknown
    private running: Promise<void> = Promise.resolve()

    private constructor(
        private readonly options: TrafficScanOptions,
        private offset: number
    ) {}

    static async start(options: TrafficScanOptions): Promise<TrafficScan> {
        const offset =
            options.beginExclusive ?? (await ledgerEnd(options.ledger))
        const scan = new TrafficScan(options, offset)
        scan.running = scan.follow()
        // Observing `finished` is optional; failures also reach `waitForCredit`.
        scan.running.catch(() => undefined)
        return scan
    }

    /** Resolves when stopped; rejects if the scan fails and stops crediting. */
    get finished(): Promise<void> {
        return this.running
    }

    /** The offset after which this scan has not yet applied anything. */
    get currentOffset(): number {
        return this.offset
    }

    async stop(): Promise<void> {
        this.aborter.abort()
        await this.running.catch(() => undefined)
    }

    /**
     * Resolves once a credit to `accountId` has been applied, including one
     * applied before this was called.
     *
     * @throws if none arrives within `timeoutMs`, or if the scan fails.
     */
    async waitForCredit(
        accountId: string,
        timeoutMs = DEFAULT_WAIT_FOR_CREDIT_TIMEOUT_MS
    ): Promise<AppliedCredit> {
        const already = this.credited.get(accountId)
        if (already !== undefined) return already
        if (this.failure !== undefined) throw this.failure

        return new Promise<AppliedCredit>((resolve, reject) => {
            const timer = setTimeout(() => {
                this.forget(accountId, waiter)
                reject(
                    new Error(
                        `No traffic credit for account ${accountId} within ${timeoutMs}ms`
                    )
                )
            }, timeoutMs)
            timer.unref?.()

            const waiter: Waiter = {
                resolve: (credit) => {
                    clearTimeout(timer)
                    resolve(credit)
                },
                reject: (error) => {
                    clearTimeout(timer)
                    reject(error)
                },
            }
            this.waiters.set(accountId, [
                ...(this.waiters.get(accountId) ?? []),
                waiter,
            ])
        })
    }

    private async follow(): Promise<void> {
        try {
            while (!this.aborter.signal.aborted) {
                const responses = await this.poll()
                for (const { update } of responses) {
                    if (this.aborter.signal.aborted) return
                    if (update !== undefined) await this.apply(update)
                }
            }
        } catch (error) {
            if (this.aborter.signal.aborted) return
            this.fail(error)
            throw error
        }
    }

    private poll(): Promise<Ops.PostV2Updates['ledgerApi']['result']> {
        const { ledger, paymaster } = this.options
        return ledger.request<Ops.PostV2Updates>({
            method: 'ledgerApi',
            params: {
                resource: '/v2/updates',
                requestMethod: 'post',
                body: {
                    beginExclusive: this.offset,
                    updateFormat: {
                        includeTransactions: {
                            // Ledger effects include the non-consuming
                            // `PublishCredit` exercise, which creates nothing.
                            transactionShape:
                                'TRANSACTION_SHAPE_LEDGER_EFFECTS',
                            eventFormat: {
                                filtersByParty: {
                                    [paymaster]: {
                                        cumulative: [
                                            {
                                                identifierFilter: {
                                                    WildcardFilter: {
                                                        value: {
                                                            includeCreatedEventBlob: false,
                                                        },
                                                    },
                                                },
                                            },
                                        ],
                                    },
                                },
                                verbose: true,
                            },
                        },
                    },
                },
                query: {
                    limit: POLL_PAGE_SIZE,
                    stream_idle_timeout_ms: POLL_IDLE_TIMEOUT_MS,
                },
            },
        })
    }

    /** Advances past `update` only after all of its credits are applied. */
    private async apply(update: Update): Promise<void> {
        if ('Transaction' in update) {
            for (const event of update.Transaction.value.events) {
                if ('ExercisedEvent' in event) {
                    await this.applyExercise(event.ExercisedEvent)
                }
            }
        }
        await this.advanceTo(offsetOf(update))
    }

    private async advanceTo(offset: number): Promise<void> {
        this.offset = offset
        await this.options.onOffset?.(offset)
    }

    private async applyExercise(exercised: ExercisedEvent): Promise<void> {
        if (
            exercised.choice !== PUBLISH_CREDIT_CHOICE ||
            exercised.interfaceId === undefined ||
            // The ledger qualifies ids by package id, codegen by package name.
            !sameQualifiedName(
                exercised.interfaceId,
                TrafficCreditReporter.templateId
            ) ||
            !exercised.actingParties.includes(this.options.paymaster)
        ) {
            return
        }

        const deduplicationId = `${exercised.offset}:${exercised.nodeId}`
        const argument = publishCreditArgument.safeParse(
            exercised.choiceArgument
        )
        if (!argument.success) {
            // Retrying cannot fix the argument, and failing here would stop
            // the scan at this offset on every restart.
            this.options.onSkipped?.({
                deduplicationId,
                contractId: exercised.contractId,
                reason: argument.error.message,
            })
            return
        }
        const { accountId, trafficAmount } = argument.data
        const account = await this.options.traffic.topUpTraffic({
            accountId,
            balanceDelta: trafficAmount,
            deduplicationId,
        })

        const applied: AppliedCredit = {
            accountId,
            balanceDelta: trafficAmount,
            balance: account.balance,
            deduplicationId,
        }
        this.credited.set(accountId, applied)
        this.options.onCredit?.(applied)
        this.settle(accountId, applied)
    }

    private settle(accountId: string, credit: AppliedCredit): void {
        const waiting = this.waiters.get(accountId)
        if (waiting === undefined) return
        this.waiters.delete(accountId)
        for (const waiter of waiting) waiter.resolve(credit)
    }

    private forget(accountId: string, waiter: Waiter): void {
        const waiting = this.waiters.get(accountId)
        if (waiting === undefined) return
        const rest = waiting.filter((candidate) => candidate !== waiter)
        if (rest.length === 0) this.waiters.delete(accountId)
        else this.waiters.set(accountId, rest)
    }

    private fail(error: unknown): void {
        this.failure = error
        for (const waiting of this.waiters.values()) {
            for (const waiter of waiting) waiter.reject(error)
        }
        this.waiters.clear()
    }
}

async function ledgerEnd(ledger: AbstractLedgerProvider): Promise<number> {
    const { offset } = await ledger.request<Ops.GetV2StateLedgerEnd>({
        method: 'ledgerApi',
        params: {
            resource: '/v2/state/ledger-end',
            requestMethod: 'get',
            query: {},
        },
    })
    return offset ?? 0
}

function sameQualifiedName(a: string, b: string): boolean {
    const moduleAndEntity = (id: string) => id.split(':').slice(1).join(':')
    return moduleAndEntity(a) === moduleAndEntity(b)
}

function offsetOf(update: Update): number {
    if ('Transaction' in update) return update.Transaction.value.offset
    if ('OffsetCheckpoint' in update)
        return update.OffsetCheckpoint.value.offset
    if ('Reassignment' in update) return update.Reassignment.value.offset
    if ('TopologyTransaction' in update) {
        return update.TopologyTransaction.value.offset
    }
    const unknownUpdate: never = update
    throw new Error(`Unknown update shape: ${JSON.stringify(unknownUpdate)}`)
}
