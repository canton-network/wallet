// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { ScopesSupport } from '@canton-network/core-wallet-user-rpc-client'

// Follows Canton's ClaimApiArea (scopes and what they imply) and the Ledger API's *ServiceAuthorization checks
export const CANTON_SCOPES = {
    'base:read':
        'Read basic participant information: its ID, ledger end and connected synchronizers',
    'ledger:read':
        'Read contracts, transactions and command results of the parties you can read as, read Daml packages, and prepare transactions for signing. Includes base:read',
    'ledger:execute':
        'Submit transactions that your parties signed with their own keys. Preparing them needs ledger:read',
    'ledger:act':
        'Submit commands for the parties you can act as, signed by the participant. Includes ledger:read, ledger:execute and base:read',
    'users:self': 'Read your own ledger user and its rights',
    'users:read': 'Read all ledger users and their rights. Includes users:self',
    'users:write':
        "Create, change and delete ledger users, and grant or revoke any user's rights, including your own. Works only if your ledger user is an admin. Includes users:read and users:self",
    'parties:self':
        'Read details and connected synchronizers of the parties you have rights for',
    'parties:read':
        'Read details and connected synchronizers of all parties on the participant. Includes parties:self',
    'parties:allocate':
        'Allocate new parties for your own ledger user, including external ones. Includes parties:self',
    'parties:write':
        'Allocate new parties for any ledger user and change party details. Includes parties:read and parties:self',
    'idps:read': 'Read identity provider configurations',
    'idps:write':
        'Create, change and delete identity provider configurations. Includes idps:read',
    'packages:write': 'Upload and validate Daml packages on the participant',
    'vetting:write':
        'Change which Daml packages the participant accepts in transactions',
    'time:write':
        "Set the participant's ledger time, on participants that use static time",
    'traffic:self':
        'Read the traffic accounts you can charge, such as those of the parties you can act or execute as',
    'traffic:read': 'Read all traffic accounts. Includes traffic:self',
    'traffic:write':
        'Credit and debit traffic accounts, and prune traffic records. Includes traffic:read and traffic:self',
} as const satisfies Record<string, string>

export type CantonScope = keyof typeof CANTON_SCOPES

export const isCantonScope = (scope: string): scope is CantonScope =>
    Object.hasOwn(CANTON_SCOPES, scope)

export type ScopesAssessment =
    // No scopes requested, the token has full access
    | { verdict: 'none' }
    // All scopes are recognized, the token is restricted to them
    | { verdict: 'scoped'; recognized: CantonScope[] }
    // The token is restricted to the recognized scopes, the unrecognized ones may have any effect
    | {
          verdict: 'partial'
          recognized: CantonScope[]
          unrecognized: string[]
      }
    // No scope is recognized, so the token likely has full access
    | { verdict: 'unrecognized'; unrecognized: string[] }

const normalizeScopes = (scopes: string[]): string[] => [
    ...new Set(scopes.map((scope) => scope.trim()).filter(Boolean)),
]

export function assessScopes(scopes: string[] = []): ScopesAssessment {
    const requested = normalizeScopes(scopes)
    const recognized = requested.filter(isCantonScope)
    const unrecognized = requested.filter((scope) => !isCantonScope(scope))

    if (!requested.length) return { verdict: 'none' }
    if (!unrecognized.length) return { verdict: 'scoped', recognized }
    if (!recognized.length) return { verdict: 'unrecognized', unrecognized }
    return { verdict: 'partial', recognized, unrecognized }
}

/** The scopes of an issued access token, compared with the scopes a dApp requested */
export interface ScopeReviewInput {
    /** Scopes the dApp requested */
    requested: string[]
    /** Scopes in the issued access token */
    granted: string[]
    /** Scopes the network itself asks for, expected in the token on top of the requested ones */
    networkScopes?: string[]
}

export type { ScopesSupport }

/** The token's scopes compared with the requested ones, on a ledger with the given scopes support */
export interface ScopeReviewContext extends ScopeReviewInput {
    scopesSupport: ScopesSupport
}

/** How the scopes of an issued access token differ from the requested ones */
export interface ScopesDiff {
    /** Requested, but not in the token, so the dApp gets less access than it requested */
    missing: string[]
    /** Recognized scopes in the token that nobody requested, so the dApp gets more access than it requested */
    extraRecognized: CantonScope[]
    /** Unrecognized scopes in the token that nobody requested, e.g. defaults added by an identity provider */
    extraUnrecognized: string[]
}

export function diffScopes({
    requested,
    granted,
    networkScopes = [],
}: ScopeReviewInput): ScopesDiff {
    const requestedScopes = normalizeScopes(requested)
    const grantedScopes = normalizeScopes(granted)
    const expected = new Set([...requestedScopes, ...networkScopes])
    const extra = grantedScopes.filter((scope) => !expected.has(scope))
    return {
        missing: requestedScopes.filter(
            (scope) => !grantedScopes.includes(scope)
        ),
        extraRecognized: extra.filter(isCantonScope),
        extraUnrecognized: extra.filter((scope) => !isCantonScope(scope)),
    }
}

/** The token's scopes that matter to the dApp: the network's own scopes are left out unless the dApp requested them too */
export function grantedDappScopes({
    requested,
    granted,
    networkScopes = [],
}: ScopeReviewInput): string[] {
    const requestedScopes = new Set(normalizeScopes(requested))
    const network = new Set(networkScopes)
    return normalizeScopes(granted).filter(
        (scope) => requestedScopes.has(scope) || !network.has(scope)
    )
}

const hasLimitedAccess = (scopes: string[]): boolean => {
    const { verdict } = assessScopes(scopes)
    return verdict === 'scoped' || verdict === 'partial'
}

export type ScopeReviewState =
    // The token has exactly the requested recognized scopes, on a ledger that enforces them
    | 'as-requested'
    // The dApp requested limited access, but no recognized scope made it into the token, so it likely has full access
    | 'full-access'
    // The token has recognized scopes the dApp didn't request
    | 'more-access'
    // The token has recognized scopes the dApp didn't request, and lacks some it requested
    | 'different-access'
    // The token lacks recognized scopes the dApp requested, so the dApp may not work as expected
    | 'less-access'
    // The dApp requested full access, but the token has recognized scopes, so its access is limited to them
    | 'limited-access'
    // The dApp requested full access and gets it, on a ledger that enforces scopes
    | 'unrestricted'
    // The dApp requested scopes, but the ledger doesn't enforce scopes, so it gets full access
    | 'unsupported'
    // The dApp requested scopes, but it's unknown whether the ledger enforces scopes
    | 'unconfirmed'

/**
 * What the user has to approve about the issued access token before it's handed to the dApp.
 * Requested limited access is always approved, even when the token matches the request.
 * Undefined when nothing needs approval: no scopes were requested on a ledger that may not enforce scopes,
 * or only the network's own scopes limit the token.
 */
export function scopeReviewState(
    context: ScopeReviewContext
): ScopeReviewState | undefined {
    // Unrecognized scopes count too: the ledger may know scopes this list lacks
    const requestedAnyScope = normalizeScopes(context.requested).length > 0
    if (context.scopesSupport === 'unsupported') {
        return requestedAnyScope ? 'unsupported' : undefined
    }
    if (context.scopesSupport === 'unknown') {
        return requestedAnyScope ? 'unconfirmed' : undefined
    }

    const requestedLimitedAccess = hasLimitedAccess(context.requested)

    // The network's own scopes limit the token too, but only the other ones need the user's approval
    const tokenLimitedAccess = hasLimitedAccess(context.granted)
    if (!requestedLimitedAccess) {
        if (hasLimitedAccess(grantedDappScopes(context))) {
            return 'limited-access'
        }
        return tokenLimitedAccess ? undefined : 'unrestricted'
    }
    if (!tokenLimitedAccess) return 'full-access'

    const diff = diffScopes(context)
    const missing = diff.missing.some(isCantonScope)
    const extra = diff.extraRecognized.length > 0
    if (missing && extra) return 'different-access'
    if (extra) return 'more-access'
    if (missing) return 'less-access'
    return 'as-requested'
}

export type ScopeStatus =
    // Requested, and in the token
    | 'granted'
    // In the token, but not requested
    | 'added'
    // Requested, but not in the token
    | 'missing'
    // Requested, but the ledger doesn't enforce scopes
    | 'not-enforced'

export interface ReviewedScope<Scope extends string = string> {
    scope: Scope
    status: ScopeStatus
}

/** The token's scopes as the user reviews them, the added ones first, then the missing and the granted ones */
export interface ReviewedScopes {
    scopes: ReviewedScope<CantonScope>[]
    /** Unrecognized scopes, left out of {@link scopes}. Their status only says whether they're in the token, as their effect is unknown */
    unrecognized: ReviewedScope[]
}

const STATUS_ORDER: ScopeStatus[] = ['added', 'missing', 'granted']

/** Compares the scopes in the token with the requested ones */
function compareScopes<Scope extends string>(
    requested: Scope[],
    granted: Scope[]
): ReviewedScope<Scope>[] {
    const status = (scope: Scope): ScopeStatus =>
        !requested.includes(scope)
            ? 'added'
            : granted.includes(scope)
              ? 'granted'
              : 'missing'
    return [...new Set([...granted, ...requested])]
        .map((scope) => ({ scope, status: status(scope) }))
        .sort(
            (a, b) =>
                STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status)
        )
}

export function reviewedScopes(context: ScopeReviewContext): ReviewedScopes {
    const requestedScopes = normalizeScopes(context.requested)
    const requested = requestedScopes.filter(isCantonScope)
    const granted = grantedDappScopes(context)
    const grantedRecognized = granted.filter(isCantonScope)
    const isUnrecognized = (scope: string) => !isCantonScope(scope)
    const unrecognized = compareScopes(
        requestedScopes.filter(isUnrecognized),
        granted.filter(isUnrecognized)
    )

    // Which recognized scopes the token has doesn't matter when the ledger ignores them
    if (context.scopesSupport === 'unsupported') {
        return {
            scopes: requested.map((scope) => ({
                scope,
                status: 'not-enforced',
            })),
            unrecognized,
        }
    }

    // Without limited access requested, every scope in the token is within what the dApp requested
    if (!hasLimitedAccess(context.requested)) {
        return {
            scopes: grantedRecognized.map((scope) => ({
                scope,
                status: 'granted',
            })),
            unrecognized,
        }
    }

    return { scopes: compareScopes(requested, grantedRecognized), unrecognized }
}
