// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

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

export type ScopeReviewReason =
    // The token has recognized scopes the dApp didn't request
    | 'extra-scopes'
    // The token lacks recognized scopes the dApp requested, so the dApp may not work as expected
    | 'missing-scopes'
    // The dApp requested limited access, but no recognized scope made it into the token, so it likely has full access
    | 'full-access'
    // The dApp requested full access, but the token has recognized scopes, so its access is limited to them
    | 'limited-access'

/**
 * Why the user has to approve the issued access token before it's handed to the dApp.
 * Empty when the token's recognized scopes are exactly the ones the dApp requested.
 */
export function scopeReviewReasons(
    input: ScopeReviewInput
): ScopeReviewReason[] {
    const requested = assessScopes(input.requested)
    const granted = assessScopes(grantedDappScopes(input))
    const requestedLimitedAccess =
        requested.verdict === 'scoped' || requested.verdict === 'partial'
    const grantedLimitedAccess =
        granted.verdict === 'scoped' || granted.verdict === 'partial'

    if (!requestedLimitedAccess) {
        return grantedLimitedAccess ? ['limited-access'] : []
    }

    const diff = diffScopes(input)
    const reasons: ScopeReviewReason[] = []
    if (!grantedLimitedAccess) {
        reasons.push('full-access')
    } else if (diff.missing.some(isCantonScope)) {
        reasons.push('missing-scopes')
    }
    if (diff.extraRecognized.length > 0) {
        reasons.push('extra-scopes')
    }
    return reasons
}
