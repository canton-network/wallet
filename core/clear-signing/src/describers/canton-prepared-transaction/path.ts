// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { Value } from '@canton-network/core-ledger-proto'

/** The root of a path into the create argument, or the choice argument of an exercise. */
export const ARGUMENT_PREFIX = '#.'

/** The root of a path into the create argument of the contract an exercise acts on. */
export const CONTRACT_PREFIX = '@.contract.'

/** Container fields of the prepared transaction, shared by create and exercise. */
export const SHARED_CONTAINER_FIELDS = [
    'contractId',
    'signatories',
    'stakeholders',
    'synchronizerId',
    'actAs',
] as const

/** Container fields that exist only on an exercise node. */
export const EXERCISE_ONLY_CONTAINER_FIELDS = [
    'actingParties',
    'choiceObservers',
    'consuming',
] as const

const SHARED_CONTAINER = new Set<string>(SHARED_CONTAINER_FIELDS)
const EXERCISE_CONTAINER = new Set<string>(EXERCISE_ONLY_CONTAINER_FIELDS)

interface SharedContainer {
    contractId: string
    signatories: readonly string[]
    stakeholders: readonly string[]
    synchronizerId: string
    actAs: readonly string[]
}

/** The prepared-transaction values a container path reads. */
export type ContainerFields =
    | (SharedContainer & { kind: 'create' })
    | (SharedContainer & {
          kind: 'exercise'
          actingParties: readonly string[]
          choiceObservers: readonly string[]
          consuming: boolean
      })

/**
 * The value a container path names. An exercise-only field on a create, or an unknown name, fails.
 *
 * @throws PathError when the path does not name a container field of this node
 */
export function containerValue(name: string, source: ContainerFields): Value {
    if (EXERCISE_CONTAINER.has(name)) {
        if (source.kind !== 'exercise') {
            throw new PathError(`'@.${name}' is only valid on an exercise`)
        }
        switch (name) {
            case 'actingParties':
                return parties(source.actingParties)
            case 'choiceObservers':
                return parties(source.choiceObservers)
            case 'consuming':
                return { sum: { oneofKind: 'bool', bool: source.consuming } }
            default:
                throw new PathError(`unknown container field '@.${name}'`)
        }
    }
    if (!SHARED_CONTAINER.has(name)) {
        throw new PathError(`unknown container field '@.${name}'`)
    }
    switch (name) {
        case 'contractId':
            return contractIdValue(source.contractId)
        case 'signatories':
            return parties(source.signatories)
        case 'stakeholders':
            return parties(source.stakeholders)
        case 'synchronizerId':
            return { sum: { oneofKind: 'text', text: source.synchronizerId } }
        case 'actAs':
            return parties(source.actAs)
        default:
            throw new PathError(`unknown container field '@.${name}'`)
    }
}

function parties(ids: readonly string[]): Value {
    return {
        sum: {
            oneofKind: 'list',
            list: {
                elements: ids.map((party) => ({
                    sum: { oneofKind: 'party' as const, party },
                })),
            },
        },
    }
}

function contractIdValue(id: string): Value {
    return { sum: { oneofKind: 'contractId', contractId: id } }
}

/** One step of a data path, after its root. */
export type Step =
    | { kind: 'name'; name: string }
    | { kind: 'key'; key: string }
    | { kind: 'index'; index: number }
    | { kind: 'all' }
    | { kind: 'slice'; start?: number; end?: number }

/** A parsed path: a data root and its steps, or a container value of the prepared transaction. */
export type Path =
    | { kind: 'data'; root: 'argument' | 'contract'; steps: Step[] }
    | { kind: 'container'; name: string }

export class PathError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'PathError'
    }
}

const NAME = /^[A-Za-z_][A-Za-z0-9_]*/
// "0", or an optional minus, then a digit from 1 to 9 and further digits. "-0" is not an int.
const INT = /^(?:0|-?[1-9][0-9]*)/

/**
 * Parses a path. A data path starts at `#.` or `@.contract.` and is followed by a name and further
 * steps: `.name`, `["key"]`, `[]`, `[n]` or a slice `[a:b]` with at least one bound. A container
 * path is `@.` and a name, with no further steps. Whether the container name exists, and on which
 * node, is checked when the path is resolved and when the descriptor is validated.
 *
 * @throws PathError when the path does not follow the syntax
 */
export function parsePath(path: string): Path {
    if (path.startsWith(ARGUMENT_PREFIX)) {
        return dataPath(path, 'argument', ARGUMENT_PREFIX.length)
    }
    if (path.startsWith(CONTRACT_PREFIX)) {
        return dataPath(path, 'contract', CONTRACT_PREFIX.length)
    }
    if (path.startsWith('@.')) {
        const name = path.slice(2)
        if (NAME.exec(name)?.[0] === name) {
            return { kind: 'container', name }
        }
    }
    throw new PathError(
        `invalid path '${path}': it starts with '#.', '@.contract.' or names an '@.' value`
    )
}

function dataPath(
    path: string,
    root: 'argument' | 'contract',
    start: number
): Path {
    const steps: Step[] = []
    let pos = start
    const first = NAME.exec(path.slice(pos))?.[0]
    if (first === undefined) {
        throw invalidAt(path, pos)
    }
    steps.push({ kind: 'name', name: first })
    pos += first.length
    while (pos < path.length) {
        if (path[pos] === '.') {
            const name = NAME.exec(path.slice(pos + 1))?.[0]
            if (name === undefined) throw invalidAt(path, pos + 1)
            steps.push({ kind: 'name', name })
            pos += 1 + name.length
        } else if (path.startsWith('["', pos)) {
            const end = quotedKeyEnd(path, pos + 1)
            steps.push({ kind: 'key', key: mapKey(path, pos + 1, end) })
            pos = end + 2
        } else if (path[pos] === '[') {
            const close = path.indexOf(']', pos)
            if (close < 0) throw invalidAt(path, pos)
            steps.push(listStep(path, pos + 1, close))
            pos = close + 1
        } else {
            throw invalidAt(path, pos)
        }
    }
    return { kind: 'data', root, steps }
}

function invalidAt(path: string, pos: number): PathError {
    return new PathError(`invalid path '${path}' at offset ${pos}`)
}

// The text between `[` and `]`: empty, an int, or a slice with at least one bound.
function listStep(path: string, start: number, end: number): Step {
    const inner = path.slice(start, end)
    if (inner === '') return { kind: 'all' }
    const colon = inner.indexOf(':')
    if (colon < 0) {
        return { kind: 'index', index: intAt(path, start, inner) }
    }
    const from = inner.slice(0, colon)
    const to = inner.slice(colon + 1)
    if (from === '' && to === '') {
        throw new PathError(
            `invalid path '${path}': a slice needs at least one bound`
        )
    }
    return {
        kind: 'slice',
        ...(from !== '' && { start: intAt(path, start, from) }),
        ...(to !== '' && { end: intAt(path, start + colon + 1, to) }),
    }
}

function intAt(path: string, pos: number, text: string): number {
    const n = Number(text)
    if (INT.exec(text)?.[0] !== text || !Number.isSafeInteger(n)) {
        throw invalidAt(path, pos)
    }
    return n
}

// Returns the offset of the closing quote of the JSON string starting at `start`, which must be
// followed by `]`.
function quotedKeyEnd(s: string, start: number): number {
    for (let i = start + 1; i < s.length; i++) {
        if (s[i] === '\\') {
            i++
        } else if (s[i] === '"') {
            if (s[i + 1] !== ']') break
            return i
        }
    }
    throw new PathError(`unterminated map key in '${s}'`)
}

// `start` is the opening quote. `end` is the closing quote. The slice is a JSON string.
// JSON.parse throws SyntaxError on a bad escape; a field failure is a PathError.
function mapKey(path: string, start: number, end: number): string {
    const raw = path.slice(start, end + 1)
    try {
        const key: unknown = JSON.parse(raw)
        if (typeof key === 'string') return key
    } catch (err) {
        if (!(err instanceof SyntaxError)) throw err
    }
    throw new PathError(`invalid map key in '${path}'`)
}

/** Whether a path can select several values: it has a `[]` or a slice step. */
export function selectsMany(path: Path): boolean {
    return (
        path.kind === 'data' &&
        path.steps.some((s) => s.kind === 'all' || s.kind === 'slice')
    )
}

/**
 * One value a path selects, or why it cannot be selected. `indices` holds the index, in its list, of
 * the element each `[]` or slice step selected on the way, outermost first.
 */
export type Selected =
    | {
          indices: number[]
          value: Value
          /**
           * Set when a record has no field labelled as the path names. The ledger leaves trailing
           * `None` fields out of a record, and upgrades only append optional fields, so such a
           * field is taken to be `None`. A mistyped path looks the same.
           */
          absentField?: string
      }
    | { indices: number[]; error: PathError }

const NONE: Value = { sum: { oneofKind: 'optional', optional: {} } }

/**
 * Resolves the steps of a data path against a Daml value. A name step selects a record field by
 * label, or the payload of a variant with that constructor. `Some` is unwrapped at every step, list
 * elements included. A `None` at any step, or a record field that is not in the record, makes the
 * value `None`; for a missing field, `absentField` is set. A final `length` step on a list or text
 * map yields its number of elements as an int64. `[n]` selects one element, counting from the end
 * when negative. `[]` and a slice select several, so the result has one entry per selected element,
 * in list order, and is empty when none is selected. A step that fails gives an entry with an
 * `error`, which does not stop the other elements.
 */
export function resolvePath(root: Value, steps: readonly Step[]): Selected[] {
    return resolveFrom(root, steps, 0, [])
}

function resolveFrom(
    start: Value,
    steps: readonly Step[],
    from: number,
    indices: number[]
): Selected[] {
    let current = start
    for (let i = from; i < steps.length; i++) {
        const step = steps[i]
        const v = unwrapSome(current)
        if (isNone(v)) {
            return [{ indices, value: NONE }]
        }
        if (step.kind === 'name' && lacksField(v, step.name)) {
            return [{ indices, value: NONE, absentField: step.name }]
        }
        try {
            if (step.kind === 'all' || step.kind === 'slice') {
                const elements = listElements(v, step)
                return selectedIndices(elements.length, step).flatMap((n) =>
                    resolveFrom(present(elements[n]), steps, i + 1, [
                        ...indices,
                        n,
                    ])
                )
            }
            current = applyStep(v, step, i === steps.length - 1)
        } catch (err) {
            if (!(err instanceof PathError)) throw err
            return [{ indices, error: err }]
        }
    }
    return [{ indices, value: unwrapSome(current) }]
}

function selectedIndices(
    length: number,
    step: Extract<Step, { kind: 'all' | 'slice' }>
): number[] {
    if (step.kind === 'all') {
        return Array.from({ length }, (_, n) => n)
    }
    const clamp = (bound: number) =>
        Math.min(length, Math.max(0, bound < 0 ? length + bound : bound))
    const start = clamp(step.start ?? 0)
    const end = clamp(step.end ?? length)
    return Array.from({ length: Math.max(0, end - start) }, (_, n) => start + n)
}

function lacksField(v: Value, name: string): boolean {
    return (
        v.sum.oneofKind === 'record' &&
        !v.sum.record.fields.some((f) => f.label === name)
    )
}

export function isNone(v: Value): boolean {
    return v.sum.oneofKind === 'optional' && !v.sum.optional.value
}

function applyStep(
    v: Value,
    step: Exclude<Step, { kind: 'all' | 'slice' }>,
    isLast: boolean
): Value {
    const sum = v.sum
    switch (step.kind) {
        case 'key': {
            if (sum.oneofKind !== 'textMap') {
                throw new PathError(
                    `map key '${step.key}' applied to ${describeKind(v)}`
                )
            }
            const entry = sum.textMap.entries.find((e) => e.key === step.key)
            if (!entry) {
                throw new PathError(`no map entry '${step.key}'`)
            }
            return present(entry.value)
        }
        case 'index': {
            const elements = listElements(v, step)
            const n = step.index < 0 ? elements.length + step.index : step.index
            if (n < 0 || n >= elements.length) {
                throw new PathError(
                    `index ${step.index} is outside a list of ${elements.length}`
                )
            }
            return present(elements[n])
        }
        case 'name':
            return selectName(v, step.name, isLast)
    }
}

function listElements(v: Value, step: Step): readonly Value[] {
    if (v.sum.oneofKind !== 'list') {
        throw new PathError(
            `list step '${showStep(step)}' applied to ${describeKind(v)}`
        )
    }
    return v.sum.list.elements
}

function showStep(step: Step): string {
    switch (step.kind) {
        case 'all':
            return '[]'
        case 'index':
            return `[${step.index}]`
        case 'slice':
            return `[${step.start ?? ''}:${step.end ?? ''}]`
        case 'key':
            return JSON.stringify([step.key])
        case 'name':
            return step.name
    }
}

function selectName(v: Value, name: string, isLast: boolean): Value {
    const sum = v.sum
    switch (sum.oneofKind) {
        case 'record': {
            // resolveFrom handles a missing field before it gets here
            const field = sum.record.fields.find((f) => f.label === name)
            return present(field?.value)
        }
        case 'variant':
            if (sum.variant.constructor !== name) {
                throw new PathError(
                    `variant is constructor '${sum.variant.constructor}', not '${name}'`
                )
            }
            return present(sum.variant.value)
        case 'list':
            if (name === 'length' && isLast) {
                return int64(sum.list.elements.length)
            }
            break
        case 'textMap':
            if (name === 'length' && isLast) {
                return int64(sum.textMap.entries.length)
            }
            break
    }
    throw new PathError(`'${name}' applied to ${describeKind(v)}`)
}

// Unwraps Some, however nested. A None has nothing to unwrap and is returned as is.
function unwrapSome(v: Value): Value {
    let current = v
    while (current.sum.oneofKind === 'optional' && current.sum.optional.value) {
        current = current.sum.optional.value
    }
    return current
}

function present(v: Value | undefined): Value {
    if (!v) {
        throw new PathError('value is missing')
    }
    return v
}

function int64(n: number): Value {
    return { sum: { oneofKind: 'int64', int64: String(n) } }
}

export function describeKind(v: Value): string {
    return v.sum.oneofKind ?? 'an empty value'
}
