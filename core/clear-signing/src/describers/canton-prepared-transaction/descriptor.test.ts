// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest'

import ping from '../../../examples/descriptors/canton-internal/ping.json'
import {
    DescriptorError,
    parseDescriptor,
    parseDescriptorText,
} from './descriptor.ts'

// The examples of the meta-schema in core-clear-signing-lib. The parser must agree with the schema on every one.
// No type argument: see core/tx-hashing/src/__tests__/helpers/load-vectors.ts.
const valid = {
    ...import.meta.glob(
        '../../../examples/descriptors/canton-internal/*.json',
        {
            eager: true,
            import: 'default',
        }
    ),
    ...import.meta.glob('../../../examples/descriptors/splice/*.json', {
        eager: true,
        import: 'default',
    }),
} as Record<string, unknown>
// `beyond-schema` holds descriptors the schema accepts and the parser rejects: the schema checks
// only the root of a path, and cannot relate a placeholder to its field.
const invalid = {
    ...import.meta.glob('./__tests__/fixtures/invalid-descriptors/*.json', {
        eager: true,
        import: 'default',
        query: '?raw',
    }),
    ...import.meta.glob(
        './__tests__/fixtures/invalid-descriptors/beyond-schema/*.json',
        {
            eager: true,
            import: 'default',
            query: '?raw',
        }
    ),
} as Record<string, string>

describe('parseDescriptor', () => {
    it('has the schema examples', () => {
        expect(Object.keys(valid).length).toBeGreaterThan(0)
        expect(Object.keys(invalid).length).toBeGreaterThan(0)
    })

    it.each(Object.entries(valid))('accepts %s', (_, json) => {
        expect(() => parseDescriptor(json)).not.toThrow()
    })

    it.each(Object.entries(invalid))('rejects %s', (_, text) => {
        expect(() => parseDescriptorText(text)).toThrow(DescriptorError)
    })

    it('rejects an unsupported schema', () => {
        expect(() =>
            parseDescriptor({
                ...ping,
                $schema: 'https://example.org/other.json',
            })
        ).toThrow('unsupported schema')
        expect(() =>
            parseDescriptor({
                ...ping,
                $schema:
                    'https://example.org/canton-clear-signing/v1/schema.json',
            })
        ).toThrow('unsupported schema')
    })

    it.each([
        'HashVectors:Asset:Poke',
        '7ac0650ef4d386a42bcbc7fe129f41806daa04063ff0970a5a3cdd6f4f829e68:HashVectors:Asset:Poke',
    ])('rejects a choice that is not a choice name: %s', (choice) => {
        expect(() =>
            parseDescriptor({
                ...ping,
                display: {
                    formats: { exercises: [{ choice, intent: 'Poke' }] },
                },
            })
        ).toThrow('display.formats.exercises.0.choice')
    })

    it.each([
        '$.context.template.packageId',
        '$.metadata.constants.network',
        'id',
        '@.foo',
        '@.consuming',
        '@.actingParties',
        '@.contract.id',
    ])(
        'rejects a create path that is not an argument or a shared container field: %s',
        (path) => {
            expect(() =>
                parseDescriptor({
                    ...ping,
                    display: {
                        formats: {
                            create: { intent: 'Ping', fields: [{ path }] },
                        },
                    },
                })
            ).toThrow('path')
        }
    )

    it.each([
        '@.contractId',
        '@.signatories',
        '@.stakeholders',
        '@.synchronizerId',
        '@.actAs',
    ])('accepts a shared container path on a create: %s', (path) => {
        expect(() =>
            parseDescriptor({
                ...ping,
                display: {
                    formats: { create: { intent: 'Ping', fields: [{ path }] } },
                },
            })
        ).not.toThrow()
    })

    it.each([
        [
            'an undeclared placeholder',
            { create: { intent: 'Ping', interpolatedIntent: 'Ping {#.id}' } },
            "placeholder '#.id' has no field with that path",
        ],
        [
            'a contract placeholder in create',
            {
                create: {
                    intent: 'Ping',
                    interpolatedIntent: '{@.contract.id}',
                    fields: [{ path: '#.id' }],
                },
            },
            "placeholder '@.contract.id' has no field with that path",
        ],
        [
            'a contract field in create',
            {
                create: {
                    intent: 'Ping',
                    fields: [{ path: '@.contract.id' }],
                },
            },
            'display.formats.create.fields.0.path',
        ],
        [
            'a contract placeholder without a field in its exercise',
            {
                create: { intent: 'Ping', fields: [{ path: '#.owner' }] },
                exercises: [
                    {
                        choice: 'Respond',
                        intent: 'Respond',
                        interpolatedIntent: '{@.contract.owner}',
                    },
                ],
            },
            "exercises[0] (Respond): placeholder '@.contract.owner' has no field with that path",
        ],
        [
            'a missing enum',
            {
                create: {
                    intent: 'Ping',
                    fields: [
                        {
                            path: '#.side',
                            format: 'enum',
                            params: { $ref: '$.metadata.enums.side' },
                        },
                    ],
                },
            },
            "missing enum '$.metadata.enums.side'",
        ],
        [
            'an unterminated placeholder',
            {
                create: {
                    intent: 'Ping',
                    interpolatedIntent: 'Ping {id',
                    fields: [{ path: '#.id' }],
                },
            },
            'unterminated placeholder',
        ],
        [
            'an unmatched closing brace',
            {
                create: {
                    intent: 'Ping',
                    interpolatedIntent: 'Ping id}',
                    fields: [{ path: '#.id' }],
                },
            },
            "unmatched '}'",
        ],
        [
            'a path declared twice',
            {
                create: {
                    intent: 'Ping',
                    fields: [
                        { path: '#.id' },
                        { path: '#.id', format: 'string' },
                    ],
                },
            },
            "field '#.id' is declared more than once",
        ],
        [
            'a placeholder that selects every element',
            {
                create: {
                    intent: 'Ping',
                    interpolatedIntent: 'Ping {#.legs[]}',
                    fields: [{ path: '#.legs[]' }],
                },
            },
            "placeholder '#.legs[]' selects several values",
        ],
        [
            'a placeholder that selects a slice',
            {
                create: {
                    intent: 'Ping',
                    interpolatedIntent: 'Ping {#.legs[1:].amount}',
                    fields: [{ path: '#.legs[1:].amount' }],
                },
            },
            "placeholder '#.legs[1:].amount' selects several values",
        ],
    ])('rejects %s', (_, formats, problem) => {
        expect(() =>
            parseDescriptor({ ...ping, display: { formats } })
        ).toThrow(problem)
    })

    it('treats doubled braces as literal text', () => {
        const formats = {
            create: {
                intent: 'Ping',
                interpolatedIntent: '{{id}} is {#.id}',
                fields: [{ path: '#.id' }],
            },
        }
        expect(() =>
            parseDescriptor({ ...ping, display: { formats } })
        ).not.toThrow()
    })

    it('accepts a placeholder that selects one list element', () => {
        const formats = {
            create: {
                intent: 'Ping',
                interpolatedIntent: 'Ping {#.legs[0].amount} and {#.legs[-1]}',
                fields: [{ path: '#.legs[0].amount' }, { path: '#.legs[-1]' }],
            },
        }
        expect(() =>
            parseDescriptor({ ...ping, display: { formats } })
        ).not.toThrow()
    })

    it('allows an optional field, and rejects a non-boolean', () => {
        expect(() =>
            parseDescriptor({
                ...ping,
                display: {
                    formats: {
                        create: {
                            intent: 'Ping',
                            fields: [{ path: '#.id', optional: true }],
                        },
                    },
                },
            })
        ).not.toThrow()
        expect(() =>
            parseDescriptor({
                ...ping,
                display: {
                    formats: {
                        create: {
                            intent: 'Ping',
                            fields: [{ path: '#.id', optional: 'yes' }],
                        },
                    },
                },
            })
        ).toThrow('optional')
    })

    it('accepts an interface package ID, and rejects one that is not a package ID', () => {
        const iface = {
            packageId: ping.context.preparedTransaction.template.packageId,
            moduleName: 'Canton.Internal.Ping',
            entityName: 'Asset',
        }
        expect(() =>
            parseDescriptor({
                ...ping,
                display: {
                    formats: {
                        exercises: [
                            {
                                choice: 'Respond',
                                intent: 'Respond',
                                interface: iface,
                            },
                        ],
                    },
                },
            })
        ).not.toThrow()
        expect(() =>
            parseDescriptor({
                ...ping,
                display: {
                    formats: {
                        exercises: [
                            {
                                choice: 'Respond',
                                intent: 'Respond',
                                interface: { ...iface, packageId: '55ba4deb' },
                            },
                        ],
                    },
                },
            })
        ).toThrow('packageId')
    })

    it('needs create or exercises', () => {
        expect(() =>
            parseDescriptor({ ...ping, display: { formats: {} } })
        ).toThrow('formats needs create or exercises')
        expect(() => parseDescriptor({ ...ping, display: {} })).toThrow(
            'display.formats'
        )
    })

    it('rejects the v1 shape of context and display', () => {
        expect(() =>
            parseDescriptor({
                ...ping,
                context: ping.context.preparedTransaction,
            })
        ).toThrow('context')
        expect(() =>
            parseDescriptor({ ...ping, display: ping.display.formats })
        ).toThrow('display')
    })

    it('rejects two entries for the same choice and interface', () => {
        const iface = {
            moduleName: 'Canton.Internal.Ping',
            entityName: 'Asset',
        }
        expect(() =>
            parseDescriptor({
                ...ping,
                display: {
                    formats: {
                        exercises: [
                            {
                                choice: 'Respond',
                                intent: 'Respond',
                                interface: iface,
                            },
                            {
                                choice: 'Respond',
                                intent: 'Respond',
                                interface: iface,
                            },
                        ],
                    },
                },
            })
        ).toThrow('the same choice and interface is already described')
        expect(() =>
            parseDescriptor({
                ...ping,
                display: {
                    formats: {
                        exercises: [
                            { choice: 'Respond', intent: 'Respond' },
                            {
                                choice: 'Respond',
                                intent: 'Respond through Asset',
                                interface: iface,
                            },
                        ],
                    },
                },
            })
        ).not.toThrow()
        const packageId = ping.context.preparedTransaction.template.packageId
        expect(() =>
            parseDescriptor({
                ...ping,
                display: {
                    formats: {
                        exercises: [
                            {
                                choice: 'Respond',
                                intent: 'Respond',
                                interface: { ...iface, packageId },
                            },
                            {
                                choice: 'Respond',
                                intent: 'Respond again',
                                interface: { ...iface, packageId },
                            },
                        ],
                    },
                },
            })
        ).toThrow('the same choice and interface is already described')
        expect(() =>
            parseDescriptor({
                ...ping,
                display: {
                    formats: {
                        exercises: [
                            {
                                choice: 'Respond',
                                intent: 'Respond',
                                interface: iface,
                            },
                            {
                                choice: 'Respond',
                                intent: 'Respond for this package',
                                interface: { ...iface, packageId },
                            },
                        ],
                    },
                },
            })
        ).not.toThrow()
    })

    it.each(['constructor', 'toString', 'hasOwnProperty', '__proto__'])(
        'rejects an enum reference to %s when that table is not defined',
        (name) => {
            expect(() =>
                parseDescriptor({
                    ...ping,
                    display: {
                        formats: {
                            create: {
                                intent: 'Ping',
                                fields: [
                                    {
                                        path: '#.id',
                                        format: 'enum',
                                        params: {
                                            $ref: `$.metadata.enums.${name}`,
                                        },
                                    },
                                ],
                            },
                        },
                    },
                })
            ).toThrow(`missing enum '$.metadata.enums.${name}'`)
        }
    )

    it('accepts an enum table whose name is a prototype property', () => {
        expect(() =>
            parseDescriptor({
                ...ping,
                metadata: {
                    ...ping.metadata,
                    enums: { constructor: { Yes: 'yes' } },
                },
                display: {
                    formats: {
                        create: {
                            intent: 'Ping',
                            fields: [
                                {
                                    path: '#.id',
                                    format: 'enum',
                                    params: {
                                        $ref: '$.metadata.enums.constructor',
                                    },
                                },
                            ],
                        },
                    },
                },
            })
        ).not.toThrow()
    })

    it('rejects an own __proto__ member of a strict object', () => {
        expect(() => parseDescriptor(withOwnProto({ ...ping }, 1))).toThrow(
            'Unrecognized key: "__proto__"'
        )
        const metadata = withOwnProto({ ...ping.metadata }, 1)
        expect(() => parseDescriptor({ ...ping, metadata })).toThrow(
            'Unrecognized key: "__proto__"'
        )
    })

    it('never matches a __proto__ enum name or table key', () => {
        // The key is dropped, so a reference to it is missing and the table has no such entry.
        const named = withOwnProto({}, { Yes: 'yes' })
        const parsed = parseDescriptor({
            ...ping,
            metadata: { ...ping.metadata, enums: named },
            display: { formats: { create: { intent: 'Ping' } } },
        })
        expect(Object.keys(parsed.metadata.enums ?? {})).toEqual([])

        const table = withOwnProto({ Yes: 'yes' }, 'no')
        const withTable = parseDescriptor({
            ...ping,
            metadata: { ...ping.metadata, enums: { Side: table } },
            display: { formats: { create: { intent: 'Ping' } } },
        })
        expect(withTable.metadata.enums?.Side).toEqual({ Yes: 'yes' })
    })

    it.each([
        ['an escaped quote', '["a\\"b"]'],
        ['an escaped backslash', '["a\\\\b"]'],
        ['a unicode escape', '["a\\u00e9b"]'],
        ['a non-ASCII character', '["café"]'],
        ['a chain of keys and names', '["a"]["b"].c["d"]'],
    ])('accepts a map key path with %s', (_, steps) => {
        const path = `#.values${steps}`
        expect(() =>
            parseDescriptor({
                ...ping,
                display: {
                    formats: { create: { intent: 'Ping', fields: [{ path }] } },
                },
            })
        ).not.toThrow()
    })

    it.each([
        ['every element', '#.legs[]'],
        ['one element', '#.legs[0]'],
        ['an element from the end', '#.legs[-1].amount'],
        ['a slice', '#.legs[1:3]'],
        ['a slice without an end', '#.legs[1:]'],
        ['a slice without a start', '#.legs[:-1]'],
        ['nested list steps', '#.legs[].amounts[0:2]'],
        ['a key after an element', '#.legs[0]["a"]'],
        ['a list step on the exercised contract', '@.contract.legs[0]'],
    ])('accepts a path with %s', (_, path) => {
        expect(() =>
            parseDescriptor({
                ...ping,
                display: {
                    formats: {
                        exercises: [
                            {
                                choice: 'Respond',
                                intent: 'Ping',
                                fields: [{ path }],
                            },
                        ],
                    },
                },
            })
        ).not.toThrow()
    })

    it.each([
        ['an unescaped quote', '#.values["a"b"]'],
        ['a bad escape', '#.values["a\\xb"]'],
        ['a raw control character', '#.values["a\u0007b"]'],
        ['an unterminated key', '#.values["a'],
        ['a dot before a key', '#.values.["a"]'],
        ['a leading key', '#.["a"]'],
        ['no root', 'values'],
        ['a leading list step', '#.[0]'],
        ['a dot before a list step', '#.legs.[0]'],
        ['an empty slice', '#.legs[:]'],
        ['minus zero', '#.legs[-0]'],
        ['a leading zero', '#.legs[01]'],
        ['a non-integer index', '#.legs[a]'],
        ['an unterminated list step', '#.legs[0'],
        ['two colons', '#.legs[1:2:3]'],
        ['a step after a container value', '@.signatories[0]'],
    ])('rejects a path with %s', (_, path) => {
        expect(() =>
            parseDescriptor({
                ...ping,
                display: {
                    formats: { create: { intent: 'Ping', fields: [{ path }] } },
                },
            })
        ).toThrow('display.formats.create.fields.0.path')
    })

    it.each(['', ' ', '\t\n'])('rejects blank display text %j', (text) => {
        expect(() =>
            parseDescriptor({
                ...ping,
                metadata: { ...ping.metadata, name: text },
            })
        ).toThrow('metadata.name')
    })

    it('rejects braces in a stable intent only', () => {
        expect(() =>
            parseDescriptor({
                ...ping,
                display: { formats: { create: { intent: 'Ping {id}' } } },
            })
        ).toThrow('display.formats.create.intent')
        expect(() =>
            parseDescriptor({
                ...ping,
                display: {
                    formats: {
                        create: {
                            intent: 'Ping',
                            interpolatedIntent: 'Ping {#.id}',
                            fields: [{ path: '#.id' }],
                        },
                    },
                },
            })
        ).not.toThrow()
    })
})

function withOwnProto(
    target: Record<string, unknown>,
    value: unknown
): Record<string, unknown> {
    Object.defineProperty(target, '__proto__', {
        value,
        writable: true,
        enumerable: true,
        configurable: true,
    })
    return target
}
