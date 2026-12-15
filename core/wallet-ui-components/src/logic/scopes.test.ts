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
    it('needs a full access approval when no scopes were requested and the token has full access', () => {
        expect(
            scopeReviewState({
                scopesSupport: 'supported',
                requested: [],
                granted: ['daml_ledger_api', 'offline_access'],
                networkScopes,
            })
        ).toBe('unrestricted')
    })

    it('needs a review when no scopes were requested but the token has recognized scopes', () => {
        expect(
            scopeReviewState({
                scopesSupport: 'supported',
                requested: [],
                granted: ['daml_ledger_api', 'ledger:read'],
                networkScopes,
            })
        ).toBe('limited-access')
    })

    it('needs a review when only unrecognized scopes were requested but the token has recognized scopes', () => {
        expect(
            scopeReviewState({
                scopesSupport: 'supported',
                requested: ['made:up'],
                granted: ['daml_ledger_api', 'ledger:act'],
                networkScopes,
            })
        ).toBe('limited-access')
    })

    it('needs no review when no scopes were requested and the recognized scopes come from the network', () => {
        expect(
            scopeReviewState({
                scopesSupport: 'supported',
                requested: [],
                granted: ['daml_ledger_api', 'ledger:read'],
                networkScopes: [...networkScopes, 'ledger:read'],
            })
        ).toBeUndefined()
    })

    it('asks to approve the requested access when the token has exactly the requested scopes', () => {
        expect(
            scopeReviewState({
                scopesSupport: 'supported',
                requested: ['ledger:read'],
                granted: ['daml_ledger_api', 'ledger:read'],
                networkScopes,
            })
        ).toBe('as-requested')
    })

    it('treats the access as requested when the token only lacks unrecognized scopes or adds unrecognized ones', () => {
        expect(
            scopeReviewState({
                scopesSupport: 'supported',
                requested: ['ledger:read', 'made:up'],
                granted: ['ledger:read', 'offline_access'],
                networkScopes,
            })
        ).toBe('as-requested')
    })

    it('needs a review when the token lacks recognized scopes the dApp requested', () => {
        expect(
            scopeReviewState({
                scopesSupport: 'supported',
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
                scopesSupport: 'supported',
                requested: ['ledger:read', 'users:self'],
                granted: ['ledger:read', 'ledger:act'],
                networkScopes,
            })
        ).toBe('different-access')
    })

    it('needs a review when the token has recognized scopes nobody requested', () => {
        expect(
            scopeReviewState({
                scopesSupport: 'supported',
                requested: ['ledger:read'],
                granted: ['ledger:read', 'ledger:act'],
                networkScopes,
            })
        ).toBe('more-access')
    })

    it('needs a review when no requested scope made it into the token', () => {
        expect(
            scopeReviewState({
                scopesSupport: 'supported',
                requested: ['ledger:read'],
                granted: ['openid', 'daml_ledger_api', 'offline_access'],
                networkScopes,
            })
        ).toBe('full-access')
    })

    it('needs a full access approval when only unrecognized scopes were requested and granted', () => {
        expect(
            scopeReviewState({
                scopesSupport: 'supported',
                requested: ['made:up'],
                granted: ['daml_ledger_api'],
                networkScopes,
            })
        ).toBe('unrestricted')
    })

    it("doesn't report full access when the network's own scopes limit the token", () => {
        const limitingNetworkScopes = [...networkScopes, 'ledger:read']
        expect(
            scopeReviewState({
                scopesSupport: 'supported',
                requested: ['users:self'],
                granted: ['daml_ledger_api', 'ledger:read'],
                networkScopes: limitingNetworkScopes,
            })
        ).toBe('less-access')
        expect(
            scopeReviewState({
                scopesSupport: 'supported',
                requested: [],
                granted: ['daml_ledger_api', 'ledger:read'],
                networkScopes: limitingNetworkScopes,
            })
        ).toBeUndefined()
    })

    it('reports unenforced scopes when the ledger does not support scopes', () => {
        expect(
            scopeReviewState({
                scopesSupport: 'unsupported',
                requested: ['ledger:read'],
                granted: ['daml_ledger_api', 'ledger:read'],
                networkScopes,
            })
        ).toBe('unsupported')
    })

    it('reports unconfirmed scopes when the ledger support is unknown', () => {
        expect(
            scopeReviewState({
                scopesSupport: 'unknown',
                requested: ['ledger:read'],
                granted: ['daml_ledger_api', 'ledger:read'],
                networkScopes,
            })
        ).toBe('unconfirmed')
    })

    it('reports unrecognized requested scopes when the ledger may not enforce scopes', () => {
        const states = (['unsupported', 'unknown'] as const).map(
            (scopesSupport) =>
                scopeReviewState({
                    scopesSupport,
                    requested: ['made:up'],
                    granted: ['daml_ledger_api', 'made:up'],
                    networkScopes,
                })
        )
        expect(states).toEqual(['unsupported', 'unconfirmed'])
    })

    it('needs no review without requested scopes when the ledger may not enforce scopes', () => {
        for (const scopesSupport of ['unsupported', 'unknown'] as const) {
            expect(
                scopeReviewState({
                    scopesSupport,
                    requested: [],
                    granted: ['daml_ledger_api', 'ledger:read'],
                    networkScopes,
                })
            ).toBeUndefined()
        }
    })
})

describe('reviewedScopes', () => {
    it('lists added scopes first, then missing and granted ones', () => {
        expect(
            reviewedScopes({
                scopesSupport: 'supported',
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
                scopesSupport: 'supported',
                requested: ['made:up'],
                granted: ['daml_ledger_api', 'ledger:read'],
                networkScopes,
            }).scopes
        ).toEqual([{ scope: 'ledger:read', status: 'granted' }])
    })

    it('marks the requested scopes as not enforced when the ledger does not support scopes', () => {
        expect(
            reviewedScopes({
                scopesSupport: 'unsupported',
                requested: ['ledger:read', 'users:self', 'made:up'],
                granted: ['daml_ledger_api', 'ledger:act', 'offline_access'],
                networkScopes,
            })
        ).toEqual({
            scopes: [
                { scope: 'ledger:read', status: 'not-enforced' },
                { scope: 'users:self', status: 'not-enforced' },
            ],
            unrecognized: [
                { scope: 'offline_access', status: 'added' },
                { scope: 'made:up', status: 'missing' },
            ],
        })
    })

    it('compares the scopes when the ledger support is unknown', () => {
        expect(
            reviewedScopes({
                scopesSupport: 'unknown',
                requested: ['ledger:read'],
                granted: ['daml_ledger_api', 'ledger:read'],
                networkScopes,
            }).scopes
        ).toEqual([{ scope: 'ledger:read', status: 'granted' }])
    })

    it("leaves unrecognized and network scopes out of the dApp's scopes", () => {
        expect(
            reviewedScopes({
                scopesSupport: 'supported',
                requested: ['ledger:read', 'made:up'],
                granted: ['openid', 'ledger:read', 'offline_access', 'made:up'],
                networkScopes,
            })
        ).toEqual({
            scopes: [{ scope: 'ledger:read', status: 'granted' }],
            unrecognized: [
                { scope: 'offline_access', status: 'added' },
                { scope: 'made:up', status: 'granted' },
            ],
        })
    })

    it('lists the requested unrecognized scopes missing from the token', () => {
        expect(
            reviewedScopes({
                scopesSupport: 'supported',
                requested: ['ledger:read', 'made:up'],
                granted: ['daml_ledger_api', 'ledger:read'],
                networkScopes,
            }).unrecognized
        ).toEqual([{ scope: 'made:up', status: 'missing' }])
    })

    it('compares the unrecognized scopes without limited access requested', () => {
        expect(
            reviewedScopes({
                scopesSupport: 'supported',
                requested: ['made:up'],
                granted: ['daml_ledger_api', 'made:up', 'offline_access'],
                networkScopes,
            }).unrecognized
        ).toEqual([
            { scope: 'offline_access', status: 'added' },
            { scope: 'made:up', status: 'granted' },
        ])
    })
})
