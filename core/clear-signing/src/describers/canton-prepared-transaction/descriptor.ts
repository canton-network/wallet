// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { schemaId } from '@canton-network/core-clear-signing-lib'
import { z } from 'zod'

import { parseJsonStrict, StrictJsonError } from '../../json/strict-json.ts'
import {
    ED25519_PUBLIC_KEY_PATTERN,
    ED25519_SIGNATURE_PATTERN,
} from '../../signature/signature.ts'
import { ENUM_REF_PREFIX } from './format.ts'
import { parseIntent } from './intent.ts'
import {
    EXERCISE_ONLY_CONTAINER_FIELDS,
    parsePath,
    PathError,
    selectsMany,
    SHARED_CONTAINER_FIELDS,
    type Path,
} from './path.ts'

// The patterns are those of the meta-schema in core-clear-signing-lib. The conformance test runs
// the schema and this parser on the same examples.
/** The `$id` of the meta-schema this parser implements, as a descriptor names it in `$schema`. */
export const SCHEMA_ID = schemaId('0.1.0')

const NAME = '[A-Za-z_][A-Za-z0-9_]*'

const identifier = new RegExp(`^${NAME}$`)
const dottedName = new RegExp(`^${NAME}(?:\\.${NAME})*$`)
const packageId = /^[0-9a-f]{64}$/
const SHARED_CONTAINER = new Set<string>(SHARED_CONTAINER_FIELDS)
const EXERCISE_CONTAINER = new Set<string>([
    ...SHARED_CONTAINER_FIELDS,
    ...EXERCISE_ONLY_CONTAINER_FIELDS,
])

const SHARED_CONTAINER_NAMES = SHARED_CONTAINER_FIELDS.join('|')
const EXERCISE_CONTAINER_NAMES = [...EXERCISE_CONTAINER].join('|')
/**
 * The root of a path of an exercise field: the choice argument, the exercised contract, or a
 * container value. As in the meta-schema, it checks the root only; {@link pathProblem} checks the
 * rest.
 */
export const PATH_PATTERN = new RegExp(
    `^(?:(?:#|@\\.contract)\\..+|@\\.(?:${EXERCISE_CONTAINER_NAMES}))$`
)
/** The root of a path of a create field: the create argument, or a container value of a create. */
export const CREATE_PATH_PATTERN = new RegExp(
    `^(?:#\\..+|@\\.(?:${SHARED_CONTAINER_NAMES}))$`
)

/**
 * Why `path` is not a path of a field of a create or an exercise, or undefined when it is one. A
 * create has no exercised contract and no exercise-only container value.
 */
export function pathProblem(
    path: string,
    on: 'create' | 'exercise'
): string | undefined {
    let parsed: Path
    try {
        parsed = parsePath(path)
    } catch (err) {
        if (!(err instanceof PathError)) throw err
        return err.message
    }
    if (parsed.kind === 'container') {
        const names = on === 'create' ? SHARED_CONTAINER : EXERCISE_CONTAINER
        return names.has(parsed.name)
            ? undefined
            : `'${path}' is not a container value of ${on === 'create' ? 'a create' : 'an exercise'}`
    }
    if (parsed.root === 'contract' && on === 'create') {
        return `'${path}' reads the exercised contract, which a create does not have`
    }
    return undefined
}

const enumRef = new RegExp(`^\\$\\.metadata\\.enums\\.${NAME}$`)
const semver =
    /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/
/** Display text: it contains a non-whitespace character. */
export const DISPLAY_TEXT = /\S/
/** Without braces, so display text cannot contain a placeholder. */
export const NO_BRACES = /^[^{}]*$/

const FORMATS = [
    'string',
    'number',
    'boolean',
    'party',
    'contractId',
    'dateTime',
    'duration',
    'enum',
    'raw',
] as const

/** A value to display. `optional` allows the value to be None. */
export interface Field {
    path: string
    label?: string | undefined
    format?: Format | undefined
    params?: { $ref: string } | undefined
    /** True when the path may pass through an Optional. None is shown as None. */
    optional?: boolean | undefined
}

function fieldSchema(on: 'create' | 'exercise') {
    const root = on === 'create' ? CREATE_PATH_PATTERN : PATH_PATTERN
    return z
        .strictObject({
            path: z
                .string()
                .regex(root)
                .superRefine((path, ctx) => {
                    // A path that fails the root pattern is already reported.
                    if (!root.test(path)) return
                    const problem = pathProblem(path, on)
                    if (problem !== undefined) {
                        ctx.addIssue({ code: 'custom', message: problem })
                    }
                }),
            label: z.string().regex(DISPLAY_TEXT).optional(),
            format: z.enum(FORMATS).optional(),
            params: z
                .strictObject({ $ref: z.string().regex(enumRef) })
                .optional(),
            optional: z.boolean().optional(),
        })
        .refine((f) => (f.format === 'enum') === (f.params !== undefined), {
            message:
                "params are required with format 'enum' and forbidden otherwise",
        })
}

/** A field of a create: an argument path, or a container field shared with exercises. */
const ArgumentFieldSchema: z.ZodType<Field> = fieldSchema('create')
/** A field of an exercise: its path may read the exercised contract. */
const ExerciseFieldSchema: z.ZodType<Field> = fieldSchema('exercise')

function operationSchema(field: z.ZodType<Field>) {
    return z.strictObject({
        intent: z.string().regex(DISPLAY_TEXT).regex(NO_BRACES),
        interpolatedIntent: z.string().regex(DISPLAY_TEXT).optional(),
        fields: z.array(field).optional(),
    })
}

const CreateSchema = operationSchema(ArgumentFieldSchema)

const TemplateIdSchema = z.strictObject({
    packageId: z.string().regex(packageId),
    moduleName: z.string().regex(dottedName),
    entityName: z.string().regex(identifier),
})

/**
 * An interface the template implements. `packageId` is optional. Omit it when the template's
 * package ID already selects the interface package the template was compiled against. Set it to
 * match only that package.
 */
const InterfaceSchema = z.strictObject({
    packageId: z.string().regex(packageId).optional(),
    moduleName: z.string().regex(dottedName),
    entityName: z.string().regex(identifier),
})

/** One choice of the template. `interface`, when set, names the interface the entry is for. */
const ExerciseSchema = operationSchema(ExerciseFieldSchema).extend({
    choice: z.string().regex(identifier),
    interface: InterfaceSchema.optional(),
})

// The keys are enum constructors, or `true` and `false` for a Bool; both are identifiers.
const EnumTableSchema = z
    .record(z.string().regex(identifier), z.string().regex(DISPLAY_TEXT))
    .refine((table) => Object.keys(table).length > 0, {
        message: 'an enum table needs at least one entry',
    })

const DescriptorSchema = z.strictObject({
    $schema: z.literal(SCHEMA_ID, {
        error: `unsupported schema; expected '${SCHEMA_ID}'`,
    }),
    $comment: z.string().optional(),
    context: z.strictObject({
        preparedTransaction: z.strictObject({
            template: TemplateIdSchema,
        }),
    }),
    metadata: z.strictObject({
        version: z.string().regex(semver),
        publisher: z.string().regex(DISPLAY_TEXT),
        name: z.string().regex(DISPLAY_TEXT),
        url: z.url().optional(),
        enums: z
            .record(z.string().regex(identifier), EnumTableSchema)
            .optional(),
    }),
    display: z.strictObject({
        formats: z
            .strictObject({
                create: CreateSchema.optional(),
                exercises: z.array(ExerciseSchema).min(1).optional(),
            })
            .refine(
                (f) => f.create !== undefined || f.exercises !== undefined,
                { message: 'formats needs create or exercises' }
            ),
    }),
    signatures: z
        .array(
            z.strictObject({
                scheme: z.literal('ed25519'),
                hashAlgorithm: z.string().optional(),
                signature: z.string().regex(ED25519_SIGNATURE_PATTERN),
                publicKey: z.string().regex(ED25519_PUBLIC_KEY_PATTERN),
            })
        )
        .optional(),
})

export type Descriptor = z.infer<typeof DescriptorSchema>
/** How the bound root nodes are shown: `create`, `exercises`, or both. */
export type Formats = Descriptor['display']['formats']
export type Operation = z.infer<typeof CreateSchema>
/** An exercise entry: an operation for one choice, and the interface it is exercised through. */
export type Exercise = z.infer<typeof ExerciseSchema>
export type Format = (typeof FORMATS)[number]

export class DescriptorError extends Error {
    constructor(readonly problems: string[]) {
        super(`invalid clear-signing descriptor: ${problems.join('; ')}`)
        this.name = 'DescriptorError'
    }
}

/**
 * Parses descriptor text. Duplicate member names, lone surrogates and trailing data are rejected
 * before the schema is applied, because `JSON.parse` would drop them.
 *
 * @throws DescriptorError listing every problem found
 */
export function parseDescriptorText(text: string): Descriptor {
    try {
        return parseDescriptor(parseJsonStrict(text))
    } catch (err) {
        if (!(err instanceof StrictJsonError)) throw err
        throw new DescriptorError([err.message])
    }
}

/**
 * Validates descriptor JSON against the 0.1.0 schema, and then against the rules a JSON Schema
 * cannot express: every path follows the path syntax, an operation declares each path once, every
 * placeholder equals the path of a field of the same operation that selects one value, every enum
 * reference names a table, and no two exercise entries name the same choice and interface.
 *
 * A descriptor that fails and still names a root template leaves that root `invalid`; the other
 * roots are still described.
 *
 * @throws DescriptorError listing every problem found
 */
export function parseDescriptor(json: unknown): Descriptor {
    const result = DescriptorSchema.safeParse(json)
    if (!result.success) {
        throw new DescriptorError(
            result.error.issues.map(
                (issue) =>
                    `${issue.path.join('.') || '<root>'}: ${issue.message}`
            )
        )
    }
    const problems = crossReferenceProblems(result.data)
    if (problems.length > 0) {
        throw new DescriptorError(problems)
    }
    return result.data
}

function crossReferenceProblems(d: Descriptor): string[] {
    const { create, exercises } = d.display.formats
    const problems = create ? operationProblems(d, 'create', create) : []
    const seen = new Set<string>()
    for (const [i, exercise] of (exercises ?? []).entries()) {
        const key = exerciseKey(exercise)
        if (seen.has(key)) {
            problems.push(
                `exercises[${i}] (${exercise.choice}): the same choice and interface is already described`
            )
        }
        seen.add(key)
        problems.push(
            ...operationProblems(
                d,
                `exercises[${i}] (${exercise.choice})`,
                exercise
            )
        )
    }
    return problems
}

// An entry without an interface is keyed by its choice alone, so it cannot be repeated either.
// A package ID, when set, is part of the key, so one entry can name the package and another can omit it.
function exerciseKey(exercise: Exercise): string {
    const iface = exercise.interface
    if (!iface) return exercise.choice
    const name = `${iface.moduleName}:${iface.entityName}`
    return iface.packageId
        ? `${exercise.choice} via ${iface.packageId}:${name}`
        : `${exercise.choice} via ${name}`
}

function operationProblems(
    d: Descriptor,
    where: string,
    op: Operation
): string[] {
    const problems = fieldProblems(d, where, op.fields ?? [])
    let segments
    try {
        segments = parseIntent(op.interpolatedIntent ?? '')
    } catch (err) {
        return [...problems, `${where}: ${(err as Error).message}`]
    }
    const paths = fieldPaths(op)
    for (const segment of segments) {
        if (segment.kind !== 'placeholder') continue
        if (!paths.includes(segment.path)) {
            problems.push(
                `${where}: placeholder '${segment.path}' has no field with that path`
            )
        } else if (isMultiPath(segment.path)) {
            problems.push(
                `${where}: placeholder '${segment.path}' selects several values`
            )
        }
    }
    return problems
}

// The schema has already checked the path, so a parse failure is not reported again here.
function isMultiPath(path: string): boolean {
    try {
        return selectsMany(parsePath(path))
    } catch (err) {
        if (!(err instanceof PathError)) throw err
        return false
    }
}

// Checks that a list of fields declares each path once, and that every enum reference names a table.
function fieldProblems(
    d: Descriptor,
    where: string,
    fields: Field[]
): string[] {
    const problems: string[] = []
    const seen = new Set<string>()
    const tables = d.metadata.enums
    for (const f of fields) {
        if (seen.has(f.path)) {
            problems.push(
                `${where}: field '${f.path}' is declared more than once`
            )
        }
        seen.add(f.path)
        const enumName = f.params?.$ref.slice(ENUM_REF_PREFIX.length)
        const defined =
            enumName !== undefined &&
            tables !== undefined &&
            Object.hasOwn(tables, enumName)
        if (enumName !== undefined && !defined) {
            problems.push(
                `${where}: field '${f.path}' references missing enum '${f.params?.$ref}'`
            )
        }
    }
    return problems
}

// The paths an interpolatedIntent may name: the operation's fields.
function fieldPaths(op: Operation): string[] {
    return (op.fields ?? []).map((f) => f.path)
}
