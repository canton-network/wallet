// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest'

import {
    scopeReviewReasons,
    assessScopes,
    diffScopes,
    grantedDappScopes,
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

describe('scopeReviewReasons', () => {
    it('needs no review when no scopes were requested and the token has full access', () => {
        expect(
            scopeReviewReasons({
                requested: [],
                granted: ['daml_ledger_api', 'offline_access'],
                networkScopes,
            })
        ).toEqual([])
    })

    it('needs a review when no scopes were requested but the token has recognized scopes', () => {
        expect(
            scopeReviewReasons({
                requested: [],
                granted: ['daml_ledger_api', 'ledger:read'],
                networkScopes,
            })
        ).toEqual(['limited-access'])
    })

    it('needs a review when only unrecognized scopes were requested but the token has recognized scopes', () => {
        expect(
            scopeReviewReasons({
                requested: ['made:up'],
                granted: ['daml_ledger_api', 'ledger:act'],
                networkScopes,
            })
        ).toEqual(['limited-access'])
    })

    it('needs no review when no scopes were requested and the recognized scopes come from the network', () => {
        expect(
            scopeReviewReasons({
                requested: [],
                granted: ['daml_ledger_api', 'ledger:read'],
                networkScopes: [...networkScopes, 'ledger:read'],
            })
        ).toEqual([])
    })

    it('needs no review when the token has exactly the requested scopes', () => {
        expect(
            scopeReviewReasons({
                requested: ['ledger:read'],
                granted: ['daml_ledger_api', 'ledger:read'],
                networkScopes,
            })
        ).toEqual([])
    })

    it('needs no review when the token only lacks unrecognized scopes or adds unrecognized ones', () => {
        expect(
            scopeReviewReasons({
                requested: ['ledger:read', 'made:up'],
                granted: ['ledger:read', 'offline_access'],
                networkScopes,
            })
        ).toEqual([])
    })

    it('needs a review when the token lacks recognized scopes the dApp requested', () => {
        expect(
            scopeReviewReasons({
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
        ).toEqual(['missing-scopes'])
    })

    it('reports both missing and extra recognized scopes', () => {
        expect(
            scopeReviewReasons({
                requested: ['ledger:read', 'users:self'],
                granted: ['ledger:read', 'ledger:act'],
                networkScopes,
            })
        ).toEqual(['missing-scopes', 'extra-scopes'])
    })

    it('needs a review when the token has recognized scopes nobody requested', () => {
        expect(
            scopeReviewReasons({
                requested: ['ledger:read'],
                granted: ['ledger:read', 'ledger:act'],
                networkScopes,
            })
        ).toEqual(['extra-scopes'])
    })

    it('needs a review when no requested scope made it into the token', () => {
        expect(
            scopeReviewReasons({
                requested: ['ledger:read'],
                granted: ['openid', 'daml_ledger_api', 'offline_access'],
                networkScopes,
            })
        ).toEqual(['full-access'])
    })

    it('needs no full access review when only unrecognized scopes were requested', () => {
        expect(
            scopeReviewReasons({
                requested: ['made:up'],
                granted: ['daml_ledger_api'],
                networkScopes,
            })
        ).toEqual([])
    })
})
