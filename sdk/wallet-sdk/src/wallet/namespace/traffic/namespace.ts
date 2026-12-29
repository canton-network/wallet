// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { Ops } from '@canton-network/core-provider-ledger'

import type { SDKContext } from '../../init/types/context.ts'
import type { SDKLogger } from '../../logger/logger.ts'
import type { TopUpTrafficParams, TrafficAccount } from './types.ts'

/**
 * Traffic accounting on a Canton participant.
 *
 * The endpoints behind this are only served when the participant runs with
 * `traffic-enforcement.enabled = true`; otherwise, they receive
 * 404.
 */
export class TrafficAccountNamespace {
    private readonly logger: SDKLogger

    constructor(private readonly ctx: SDKContext) {
        this.logger = ctx.logger.child({ namespace: 'TrafficAccountNamespace' })
    }

    /**
     * Current traffic balance of an account.
     *
     * Needs `ActAs` or `ExecuteAs` rights on the party the account id names.
     */
    public async getTraffic(accountId: string): Promise<TrafficAccount> {
        this.logger.debug({ accountId }, 'Fetching traffic account')

        return this.ctx.ledgerProvider.request<Ops.GetV2TrafficAccountsAccountId>(
            {
                method: 'ledgerApi',
                params: {
                    resource: '/v2/traffic/accounts/{account-id}',
                    requestMethod: 'get',
                    path: { 'account-id': accountId },
                },
            }
        )
    }

    /**
     * Applies a balance delta to an account, and reports the state it came to.
     *
     * Admin-only, and off-ledger: this moves the participant's own accounting,
     * so nothing about it is recorded on the ledger.
     *
     * `deduplicationId` identifies this top-up: retry a failed call with the
     * same id, because a new id applies the delta again.
     */
    public async topUpTraffic(
        params: TopUpTrafficParams
    ): Promise<TrafficAccount> {
        const { accountId, balanceDelta, deduplicationId } = params

        if (!Number.isFinite(balanceDelta)) {
            return this.ctx.error.throw({
                message: `topUpTraffic needs a finite balanceDelta, got ${balanceDelta}`,
                type: 'BadRequest',
            })
        }

        this.logger.debug(
            { accountId, balanceDelta, deduplicationId },
            'Topping up traffic account'
        )

        const updated =
            await this.ctx.ledgerProvider.request<Ops.PostV2TrafficAccounts>({
                method: 'ledgerApi',
                params: {
                    resource: '/v2/traffic/accounts',
                    requestMethod: 'post',
                    body: { accountId, balanceDelta, deduplicationId },
                },
            })

        if (updated?.response == null) {
            return this.ctx.error.throw({
                message: `Participant returned no account state for traffic account ${accountId} (delta ${balanceDelta}, deduplication id ${deduplicationId})`,
                type: 'Unexpected',
            })
        }

        return updated.response
    }
}
