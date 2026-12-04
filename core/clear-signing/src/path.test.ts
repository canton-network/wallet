// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { Value } from '@canton-network/core-ledger-proto'
import { describe, expect, it } from 'vitest'

import {
    parsePath,
    PathError,
    resolvePath,
    selectsMany,
    type Selected,
    type Step,
} from './path.ts'

/** The steps of a data path. */
function steps(path: string): Step[] {
    const parsed = parsePath(path)
    if (parsed.kind !== 'data') throw new Error(`'${path}' is not a data path`)
    return parsed.steps
}

describe('parsePath', () => {
    it('splits a path into its root and steps', () => {
        expect(parsePath('#.settlement.executors.length')).toEqual({
            kind: 'data',
            root: 'argument',
            steps: [
                { kind: 'name', name: 'settlement' },
                { kind: 'name', name: 'executors' },
                { kind: 'name', name: 'length' },
            ],
        })
        expect(parsePath('@.contract.owner')).toEqual({
            kind: 'data',
            root: 'contract',
            steps: [{ kind: 'name', name: 'owner' }],
        })
        expect(parsePath('@.actAs')).toEqual({
            kind: 'container',
            name: 'actAs',
        })
    })

    it('reads quoted map keys, including escapes and separators', () => {
        expect(
            steps('#.meta.values["a \\"quoted\\" key with } and ]"]')
        ).toEqual([
            { kind: 'name', name: 'meta' },
            { kind: 'name', name: 'values' },
            { kind: 'key', key: 'a "quoted" key with } and ]' },
        ])
    })

    it('reads list steps', () => {
        expect(steps('#.legs[]')).toEqual([
            { kind: 'name', name: 'legs' },
            { kind: 'all' },
        ])
        expect(steps('#.legs[0].amount[-1]')).toEqual([
            { kind: 'name', name: 'legs' },
            { kind: 'index', index: 0 },
            { kind: 'name', name: 'amount' },
            { kind: 'index', index: -1 },
        ])
        expect(steps('#.legs[1:3]')).toEqual([
            { kind: 'name', name: 'legs' },
            { kind: 'slice', start: 1, end: 3 },
        ])
        expect(steps('#.legs[-2:]')).toEqual([
            { kind: 'name', name: 'legs' },
            { kind: 'slice', start: -2 },
        ])
        expect(steps('#.legs[:2]["k"]')).toEqual([
            { kind: 'name', name: 'legs' },
            { kind: 'slice', end: 2 },
            { kind: 'key', key: 'k' },
        ])
    })

    it.each([
        '',
        'amount',
        '#.',
        '#..amount',
        '#.amount.',
        '#.a..b',
        '#.values["open',
        '#.1amount',
        '#.[]',
        '#.executors.[]',
        '#.executors[:]',
        '#.executors[-0]',
        '#.executors[01]',
        '#.executors[1.5]',
        '#.executors[a]',
        '#.executors[0',
        '#.executors[1:2:3]',
        `#.executors[${'9'.repeat(20)}]`,
        '#.values["\\q"]',
        '@.contract.',
        '@.contract.[0]',
        '@.actAs[0]',
        '@.actAs.length',
        '$.metadata.enums.side',
    ])('rejects %j', (path) => {
        expect(() => parsePath(path)).toThrow(PathError)
    })

    it('tells a path that selects several values', () => {
        expect(selectsMany(parsePath('#.legs[]'))).toBe(true)
        expect(selectsMany(parsePath('#.legs[0].xs[1:]'))).toBe(true)
        expect(selectsMany(parsePath('#.legs[0]'))).toBe(false)
        expect(selectsMany(parsePath('#.legs[-1].amount'))).toBe(false)
        expect(selectsMany(parsePath('@.actAs'))).toBe(false)
    })
})

describe('resolvePath', () => {
    const none: Value = { sum: { oneofKind: 'optional', optional: {} } }
    const some = (value: Value): Value => ({
        sum: { oneofKind: 'optional', optional: { value } },
    })
    const int = (n: number): Value => ({
        sum: { oneofKind: 'int64', int64: String(n) },
    })
    const list = (...elements: Value[]): Value => ({
        sum: { oneofKind: 'list', list: { elements } },
    })
    const record = (label: string, value: Value): Value => ({
        sum: { oneofKind: 'record', record: { fields: [{ label, value }] } },
    })
    const one = (root: Value, path: string): Selected => {
        const selected = resolvePath(root, steps(path))
        expect(selected).toHaveLength(1)
        return selected[0] as Selected
    }
    const errorOf = (s: Selected | undefined) =>
        s && 'error' in s ? s.error.message : undefined

    it('makes the value None when a step is None', () => {
        expect(one(record('x', some(none)), '#.x.y')).toEqual({
            indices: [],
            value: none,
        })
    })

    it('unwraps a Some at any step', () => {
        expect(one(record('x', some(record('y', int(1)))), '#.x.y')).toEqual({
            indices: [],
            value: int(1),
        })
        expect(one(record('x', record('y', int(1))), '#.x.y')).toEqual({
            indices: [],
            value: int(1),
        })
    })

    it('returns a None that the path names, and unwraps Some', () => {
        expect(one(record('x', some(none)), '#.x')).toMatchObject({
            value: none,
        })
        expect(one(record('x', some(int(1))), '#.x')).toMatchObject({
            value: int(1),
        })
    })

    it('returns a list as a whole', () => {
        const xs = list(int(1))
        expect(one(record('xs', xs), '#.xs')).toMatchObject({ value: xs })
    })

    it('does not count a GenMap', () => {
        const genMap: Value = {
            sum: { oneofKind: 'genMap', genMap: { entries: [] } },
        }
        expect(errorOf(one(record('m', genMap), '#.m.length'))).toBe(
            "'length' applied to genMap"
        )
    })

    it('selects a record field named length', () => {
        expect(one(record('length', int(7)), '#.length')).toMatchObject({
            value: int(7),
        })
    })

    it('takes a field missing from a record to be None, and says so', () => {
        expect(one(record('x', int(1)), '#.y')).toEqual({
            indices: [],
            value: none,
            absentField: 'y',
        })
        expect(one(record('x', int(1)), '#.y.z')).toEqual({
            indices: [],
            value: none,
            absentField: 'y',
        })
        expect(one(record('x', int(1)), '#.x')).toEqual({
            indices: [],
            value: int(1),
        })
    })

    it('only counts on the last step', () => {
        expect(errorOf(one(record('xs', list()), '#.xs.length.foo'))).toBe(
            "'length' applied to list"
        )
    })

    describe('list steps', () => {
        const xs = record('xs', list(int(10), int(11), int(12), int(13)))

        it('selects one element, from the start or the end', () => {
            expect(one(xs, '#.xs[0]')).toEqual({ indices: [], value: int(10) })
            expect(one(xs, '#.xs[-1]')).toEqual({ indices: [], value: int(13) })
            expect(one(xs, '#.xs[-4]')).toEqual({ indices: [], value: int(10) })
        })

        it('fails an index outside the list', () => {
            expect(errorOf(one(xs, '#.xs[4]'))).toBe(
                'index 4 is outside a list of 4'
            )
            expect(errorOf(one(xs, '#.xs[-5]'))).toBe(
                'index -5 is outside a list of 4'
            )
        })

        it('selects every element, with its index', () => {
            expect(resolvePath(xs, steps('#.xs[]'))).toEqual([
                { indices: [0], value: int(10) },
                { indices: [1], value: int(11) },
                { indices: [2], value: int(12) },
                { indices: [3], value: int(13) },
            ])
        })

        it.each([
            ['[1:3]', [1, 2]],
            ['[2:]', [2, 3]],
            ['[:1]', [0]],
            ['[-2:]', [2, 3]],
            ['[:-3]', [0]],
            ['[1:-1]', [1, 2]],
            ['[-10:2]', [0, 1]],
            ['[3:100]', [3]],
            ['[3:1]', []],
            ['[4:]', []],
        ])('slices %s to the elements at %j', (slice, indices) => {
            const selected = resolvePath(xs, steps(`#.xs${slice}`))
            expect(selected.map((s) => s.indices[0])).toEqual(indices)
        })

        it('selects nothing from an empty list', () => {
            expect(resolvePath(record('xs', list()), steps('#.xs[]'))).toEqual(
                []
            )
        })

        it('records the index of each list a value was selected from', () => {
            const nested = record(
                'legs',
                list(
                    record('xs', list(int(1), int(2))),
                    record('xs', list()),
                    record('xs', list(int(3)))
                )
            )
            expect(resolvePath(nested, steps('#.legs[].xs[]'))).toEqual([
                { indices: [0, 0], value: int(1) },
                { indices: [0, 1], value: int(2) },
                { indices: [2, 0], value: int(3) },
            ])
            // `[n]` selects one value, so it adds no index.
            expect(resolvePath(nested, steps('#.legs[0].xs[]'))).toEqual([
                { indices: [0], value: int(1) },
                { indices: [1], value: int(2) },
            ])
        })

        it('fails one element without stopping the others', () => {
            const legs = record(
                'legs',
                list(record('amount', int(1)), int(2), some(none))
            )
            const selected = resolvePath(legs, steps('#.legs[].amount'))
            expect(selected[0]).toEqual({ indices: [0], value: int(1) })
            expect(errorOf(selected[1])).toBe("'amount' applied to int64")
            expect(selected[2]).toEqual({ indices: [2], value: none })
        })

        it('unwraps Some on list elements', () => {
            expect(
                resolvePath(
                    record('xs', some(list(some(int(1)), int(2)))),
                    steps('#.xs[]')
                )
            ).toEqual([
                { indices: [0], value: int(1) },
                { indices: [1], value: int(2) },
            ])
        })

        it('makes a None list None, not empty', () => {
            expect(resolvePath(record('xs', none), steps('#.xs[]'))).toEqual([
                { indices: [], value: none },
            ])
        })

        it('fails a list step on anything other than a list', () => {
            const textMap: Value = {
                sum: { oneofKind: 'textMap', textMap: { entries: [] } },
            }
            expect(errorOf(one(record('m', textMap), '#.m[]'))).toBe(
                "list step '[]' applied to textMap"
            )
            expect(errorOf(one(record('n', int(1)), '#.n[0]'))).toBe(
                "list step '[0]' applied to int64"
            )
            expect(errorOf(one(record('n', int(1)), '#.n[1:]'))).toBe(
                "list step '[1:]' applied to int64"
            )
        })

        it('counts the elements of each selected list', () => {
            const nested = record(
                'legs',
                list(record('xs', list(int(1))), record('xs', list()))
            )
            expect(resolvePath(nested, steps('#.legs[].xs.length'))).toEqual([
                { indices: [0], value: int(1) },
                { indices: [1], value: int(0) },
            ])
        })
    })
})
