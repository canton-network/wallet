// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest'

import {
    scopeReviewState,
    assessScopes,
    diffScopes,
    grantedDappScopes,
    reviewedScopes,
} from './scopes.ts'

describe('assessScopes', () => {
    it('reports full access when no scopes are requested', () => {
        expect(assessScopes()).toEqual({ verdict: 'none' })
        expect(assessScopes([])).toEqual({ verdict: 'none' })
        expect(assessScopes(['', '  '])).toEqual({ verdict: 'none' })
    })

    it('reports a scoped token when every scope is recognized', () => {
        expect(assessScopes(['ledger:read', 'users:self'])).toEqual({
            verdict: 'scoped',
            recognized: ['ledger:read', 'users:self'],
        })
    })

    it('separates recognized and unrecognized scopes', () => {
        expect(
            assessScopes(['ledger:read', 'l:pkg:#pkg-one', 'openid'])
        ).toEqual({
            verdict: 'partial',
            recognized: ['ledger:read'],
            unrecognized: ['l:pkg:#pkg-one', 'openid'],
        })
    })

    it('reports unrecognized scopes when none is recognized', () => {
        expect(assessScopes(['openid', 'daml_ledger_api'])).toEqual({
            verdict: 'unrecognized',
            unrecognized: ['openid', 'daml_ledger_api'],
        })
    })

    it('trims scopes, drops empty ones and removes duplicates', () => {
        expect(
            assessScopes([' ledger:read ', '', 'ledger:read', '\tledger:act'])
        ).toEqual({
            verdict: 'scoped',
            recognized: ['ledger:read', 'ledger:act'],
        })
    })

    it('recognizes only exact scope names', () => {
        // Capital I, capital L, Cyrillic small l, and inner whitespace
        for (const lookalike of [
            'Iedger:read',
            'Ledger:read',
            '\u04cfedger:read',
            'ledger: read',
        ]) {
            expect(assessScopes([lookalike])).toEqual({
                verdict: 'unrecognized',
                unrecognized: [lookalike],
            })
        }
    })
})

const networkScopes = ['openid', 'daml_ledger_api']

describe('diffScopes', () => {
    it('reports no difference when the token has the requested and network scopes', () => {
        expect(
            diffScopes({
                requested: ['ledger:read'],
                granted: ['openid', 'daml_ledger_api', 'ledger:read'],
                networkScopes,
            })
        ).toEqual({ missing: [], extraRecognized: [], extraUnrecognized: [] })
    })

    it('reports requested scopes missing in the token', () => {
        expect(
            diffScopes({
                requested: ['ledger:read', 'users:self'],
                granted: ['ledger:read'],
                networkScopes,
            }).missing
        ).toEqual(['users:self'])
    })

    it('separates recognized and unrecognized extra scopes', () => {
        expect(
            diffScopes({
                requested: ['ledger:read'],
                granted: ['ledger:read', 'ledger:act', 'offline_access'],
                networkScopes,
            })
        ).toEqual({
            missing: [],
            extraRecognized: ['ledger:act'],
            extraUnrecognized: ['offline_access'],
        })
    })
})

describe('grantedDappScopes', () => {
    it('leaves out network scopes the dApp did not request', () => {
        expect(
            grantedDappScopes({
                requested: ['ledger:read', 'openid'],
                granted: ['openid', 'daml_ledger_api', 'ledger:read'],
                networkScopes,
            })
        ).toEqual(['openid', 'ledger:read'])
    })
})

describe('scopeReviewState', () => {
    it('needs no review when no scopes were requested and the token has full access', () => {
        expect(
            scopeReviewState({
                requested: [],
                granted: ['daml_ledger_api', 'offline_access'],
                networkScopes,
            })
        ).toBeUndefined()
    })

    it('needs a review when no scopes were requested but the token has recognized scopes', () => {
        expect(
            scopeReviewState({
                requested: [],
                granted: ['daml_ledger_api', 'ledger:read'],
                networkScopes,
            })
        ).toBe('limited-access')
    })

    it('needs a review when only unrecognized scopes were requested but the token has recognized scopes', () => {
        expect(
            scopeReviewState({
                requested: ['made:up'],
                granted: ['daml_ledger_api', 'ledger:act'],
                networkScopes,
            })
        ).toBe('limited-access')
    })

    it('needs no review when no scopes were requested and the recognized scopes come from the network', () => {
        expect(
            scopeReviewState({
                requested: [],
                granted: ['daml_ledger_api', 'ledger:read'],
                networkScopes: [...networkScopes, 'ledger:read'],
            })
        ).toBeUndefined()
    })

    it('needs no review when the token has exactly the requested scopes', () => {
        expect(
            scopeReviewState({
                requested: ['ledger:read'],
                granted: ['daml_ledger_api', 'ledger:read'],
                networkScopes,
            })
        ).toBeUndefined()
    })

    it('needs no review when the token only lacks unrecognized scopes or adds unrecognized ones', () => {
        expect(
            scopeReviewState({
                requested: ['ledger:read', 'made:up'],
                granted: ['ledger:read', 'offline_access'],
                networkScopes,
            })
        ).toBeUndefined()
    })

    it('needs a review when the token lacks recognized scopes the dApp requested', () => {
        expect(
            scopeReviewState({
                requested: ['ledger:read', 'users:self'],
                granted: [
                    'daml_ledger_api',
                    'offline_access',
                    'email',
                    'ledger:read',
                    'openid',
                ],
                networkScopes: [
                    'openid',
                    'email',
                    'daml_ledger_api',
                    'offline_access',
                ],
            })
        ).toBe('less-access')
    })

    it('reports both missing and extra recognized scopes', () => {
        expect(
            scopeReviewState({
                requested: ['ledger:read', 'users:self'],
                granted: ['ledger:read', 'ledger:act'],
                networkScopes,
            })
        ).toBe('different-access')
    })

    it('needs a review when the token has recognized scopes nobody requested', () => {
        expect(
            scopeReviewState({
                requested: ['ledger:read'],
                granted: ['ledger:read', 'ledger:act'],
                networkScopes,
            })
        ).toBe('more-access')
    })

    it('needs a review when no requested scope made it into the token', () => {
        expect(
            scopeReviewState({
                requested: ['ledger:read'],
                granted: ['openid', 'daml_ledger_api', 'offline_access'],
                networkScopes,
            })
        ).toBe('full-access')
    })

    it('needs no full access review when only unrecognized scopes were requested', () => {
        expect(
            scopeReviewState({
                requested: ['made:up'],
                granted: ['daml_ledger_api'],
                networkScopes,
            })
        ).toBeUndefined()
    })
})

describe('reviewedScopes', () => {
    it('lists added scopes first, then missing and granted ones', () => {
        expect(
            reviewedScopes({
                requested: ['ledger:read', 'users:self'],
                granted: [
                    'openid',
                    'daml_ledger_api',
                    'ledger:read',
                    'ledger:act',
                ],
                networkScopes,
            }).scopes
        ).toEqual([
            { scope: 'ledger:act', status: 'added' },
            { scope: 'users:self', status: 'missing' },
            { scope: 'ledger:read', status: 'granted' },
        ])
    })

    it('treats every scope as granted when no limited access was requested', () => {
        expect(
            reviewedScopes({
                requested: ['made:up'],
                granted: ['daml_ledger_api', 'ledger:read'],
                networkScopes,
            }).scopes
        ).toEqual([{ scope: 'ledger:read', status: 'granted' }])
    })

    it("leaves unrecognized and network scopes out of the dApp's scopes", () => {
        expect(
            reviewedScopes({
                requested: ['ledger:read', 'made:up'],
                granted: ['openid', 'ledger:read', 'offline_access', 'made:up'],
                networkScopes,
            })
        ).toEqual({
            scopes: [{ scope: 'ledger:read', status: 'granted' }],
            unrecognized: ['offline_access', 'made:up'],
        })
    })
})
