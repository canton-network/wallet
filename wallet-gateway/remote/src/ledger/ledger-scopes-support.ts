// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { LedgerClient } from '@canton-network/core-ledger-client'
import type { Logger } from 'pino'

import type {
    GetLedgerScopesSupportResult,
    ScopesSupport,
} from '../user-api/rpc-gen/typings.ts'

const VERSION_CHECK_TIMEOUT_MS = 5_000

/** Canton enforces the scopes of access tokens from 3.8 */
export function scopesSupportOf(version: string | undefined): ScopesSupport {
    const match = /^(\d+)\.(\d+)/.exec(version ?? '')
    if (!match) return 'unknown'
    const major = Number(match[1])
    const minor = Number(match[2])
    return major > 3 || (major === 3 && minor >= 8)
        ? 'supported'
        : 'unsupported'
}

/** Whether the ledger enforces token scopes. Unknown when its version can't be read in time */
export async function getLedgerScopesSupport(
    ledgerClient: Pick<LedgerClient, 'get'>,
    logger: Logger,
    timeoutMs = VERSION_CHECK_TIMEOUT_MS
): Promise<GetLedgerScopesSupportResult> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
            () => reject(new Error(`timed out after ${timeoutMs} ms`)),
            timeoutMs
        )
    })
    try {
        const { version } = await Promise.race([
            ledgerClient.get('/v2/version'),
            timeout,
        ])
        return {
            scopesSupport: scopesSupportOf(version),
            ledgerApiVersion: version,
        }
    } catch (error) {
        logger.warn({ error }, 'Could not check the Ledger API version')
        return { scopesSupport: 'unknown' }
    } finally {
        clearTimeout(timer)
    }
}
