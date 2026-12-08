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

export function assessScopes(scopes: string[] = []): ScopesAssessment {
    const requested = [
        ...new Set(scopes.map((scope) => scope.trim()).filter(Boolean)),
    ]
    const recognized = requested.filter(isCantonScope)
    const unrecognized = requested.filter((scope) => !isCantonScope(scope))

    if (!requested.length) return { verdict: 'none' }
    if (!unrecognized.length) return { verdict: 'scoped', recognized }
    if (!recognized.length) return { verdict: 'unrecognized', unrecognized }
    return { verdict: 'partial', recognized, unrecognized }
}
