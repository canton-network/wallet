// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import {
    type ClearSigner,
    type ClearSigningError,
    type ClearSigningResult,
    type ClearSignRequest,
    type OperationDescription,
    type OperationStatus,
    type SigningPayload,
    SigningPayloadKind,
    SUPPORTED_SCHEMA_VERSIONS,
    schemaId,
} from './index.ts'

const template = { packageId: 'p', moduleName: 'M', entityName: 'E' }

const payload: SigningPayload = {
    kind: SigningPayloadKind.CantonPreparedTransaction,
    preparedTransaction: 'tx',
    preparedTransactionHash: 'hash',
    hashingSchemeVersion: 'HASHING_SCHEME_VERSION_V2',
}

const KNOWN_KINDS: ReadonlySet<string> = new Set<OperationDescription['kind']>([
    'create',
    'exercise',
    'other',
])
const KNOWN_STATUSES: ReadonlySet<string> = new Set<OperationStatus>([
    'described',
    'unfilled',
    'undescribed',
    'unverified',
    'invalid',
    'indescribable',
])

// The consumer's rule: an unknown kind or status is incomplete, so a newer
// implementation cannot make an older consumer accept a description.
function isComplete({ operations }: ClearSigningResult): boolean {
    return operations.every(
        (op) =>
            KNOWN_KINDS.has(op.kind) &&
            KNOWN_STATUSES.has(op.status) &&
            op.status === 'described' &&
            op.fields.every((f) => 'value' in f)
    )
}

function rejectingWith(code: ClearSigningError['code']): ClearSigner {
    const error: ClearSigningError = Object.assign(new Error('x'), { code })
    return { clearSign: () => Promise.reject(error) }
}

describe('ClearSigner', () => {
    it('is implemented by an object with a clearSign method', async () => {
        const result: ClearSigningResult = {
            operations: [
                {
                    kind: 'create',
                    template,
                    status: 'undescribed',
                    intent: 'Create M:E',
                    fields: [],
                },
            ],
        }
        const signer: ClearSigner = {
            clearSign: () => Promise.resolve(result),
        }

        await expect(
            signer.clearSign({ payload, descriptors: [] })
        ).resolves.toBe(result)
        expect(isComplete(result)).toBe(false)
    })

    it('rejects with an error whose code says whether the hash is the problem', async () => {
        await expect(
            rejectingWith('HASH_MISMATCH').clearSign({
                payload,
                descriptors: [],
            })
        ).rejects.toMatchObject({ code: 'HASH_MISMATCH' })
    })

    it('rejects a payload it does not support with UNSUPPORTED_PAYLOAD', async () => {
        await expect(
            rejectingWith('UNSUPPORTED_PAYLOAD').clearSign({
                payload: {
                    ...payload,
                    hashingSchemeVersion: 'HASHING_SCHEME_VERSION_V4',
                },
                descriptors: [],
            })
        ).rejects.toMatchObject({ code: 'UNSUPPORTED_PAYLOAD' })
    })

    it('carries choice and interface only on an exercise', () => {
        const exercise: OperationDescription = {
            kind: 'exercise',
            template,
            choiceId: 'Respond',
            interface: template,
            status: 'unfilled',
            intent: 'The descriptor does not match this payload.',
            reason: "placeholder '{id}' failed: 'id' is None",
            fields: [{ label: 'id', error: "'id' is None" }],
            descriptor: {
                name: 'Ping',
                version: '1.0.0',
                publisher: 'Blockdaemon',
                url: 'https://example.com',
            },
        }
        const create: OperationDescription = {
            kind: 'create',
            template,
            // @ts-expect-error a create has no choice
            choiceId: 'Respond',
            status: 'undescribed',
            intent: 'Create M:E',
            fields: [],
        }

        expect(isComplete({ operations: [exercise] })).toBe(false)
        expect(create.kind).toBe('create')
    })
})

describe('SigningPayload', () => {
    it('names its kind with the enum, whose value is the string on the wire', () => {
        expect(SigningPayloadKind.CantonPreparedTransaction).toBe(
            'canton-prepared-transaction'
        )
        expect(Object.values(SigningPayloadKind)).toEqual([
            'canton-prepared-transaction',
        ])
        expect(JSON.parse(JSON.stringify(payload)).kind).toBe(
            'canton-prepared-transaction'
        )
    })

    it('accepts the enum member, not the bare string', () => {
        const bare: SigningPayload = {
            ...payload,
            // @ts-expect-error the kind must be SigningPayloadKind.CantonPreparedTransaction
            kind: 'canton-prepared-transaction',
        }
        expect(bare.kind).toBe(SigningPayloadKind.CantonPreparedTransaction)
    })

    it('requires the hashing scheme version', () => {
        // @ts-expect-error hashingSchemeVersion is required
        const missing: SigningPayload = {
            kind: SigningPayloadKind.CantonPreparedTransaction,
            preparedTransaction: 'tx',
            preparedTransactionHash: 'hash',
        }
        expect(missing.kind).toBe('canton-prepared-transaction')
    })

    it('accepts only known kinds and scheme versions', () => {
        const unknownKind: ClearSignRequest = {
            // @ts-expect-error eip712 is not a payload kind yet
            payload: { ...payload, kind: 'eip712' },
            descriptors: [],
        }
        const unknownVersion: SigningPayload = {
            ...payload,
            // @ts-expect-error V1 is not a hashing scheme version
            hashingSchemeVersion: 'HASHING_SCHEME_VERSION_V1',
        }
        expect(unknownKind.descriptors).toEqual([])
        expect(unknownVersion.kind).toBe('canton-prepared-transaction')
    })
})

describe('completeness', () => {
    const described: OperationDescription = {
        kind: 'create',
        template,
        status: 'described',
        intent: 'Create M:E',
        fields: [{ label: 'owner', value: 'alice::1220' }],
    }

    it('is complete when every operation is described without field errors', () => {
        expect(isComplete({ operations: [described] })).toBe(true)
    })

    it('treats an unknown status as incomplete', () => {
        const unknown = {
            ...described,
            status: 'partially-described',
        } as unknown as OperationDescription
        expect(isComplete({ operations: [described, unknown] })).toBe(false)
    })

    it('treats an unknown kind as incomplete', () => {
        const unknown = {
            ...described,
            kind: 'message',
        } as unknown as OperationDescription
        expect(isComplete({ operations: [unknown] })).toBe(false)
    })
})

const readSchema = (version: string) =>
    JSON.parse(
        readFileSync(
            new URL(
                `../../../api-specs/clear-signing/${version}/canton-clear-signing.schema.json`,
                import.meta.url
            ),
            'utf8'
        )
    )

describe('supported schema versions', () => {
    it.each(SUPPORTED_SCHEMA_VERSIONS)(
        'has the schema %s in api-specs, identified by its directory',
        (version) => {
            const schema = readSchema(version)
            expect(schema.version).toBe(version)
            expect(schema.$id).toBe(schemaId(version))
        }
    )
})

describe('meta-schema', () => {
    // The checks below are on the newest supported version.
    const schema = readSchema(SUPPORTED_SCHEMA_VERSIONS.at(-1)!)

    it('leaves the choice of $schema to the processor', () => {
        // A processor ignores a descriptor whose $schema it does not support,
        // before validating, so the schema itself does not pin the value.
        expect(schema.properties.$schema).not.toHaveProperty('const')
        expect(schema.required).toContain('$schema')
    })

    it('accepts only ed25519 signatures', () => {
        expect(schema.$defs.signature.properties.scheme.const).toBe('ed25519')
        expect(schema.$defs.signature.required).toContain('scheme')
    })

    it('envelopes the template binding under context.preparedTransaction', () => {
        expect(schema.$defs.context.required).toEqual(['preparedTransaction'])
        expect(schema.$defs.context.additionalProperties).toBe(false)
        expect(schema.$defs.context.properties).toEqual({
            preparedTransaction: { $ref: '#/$defs/preparedTransaction' },
        })

        expect(schema.$defs.preparedTransaction.required).toEqual(['template'])
        expect(schema.$defs.preparedTransaction.additionalProperties).toBe(
            false
        )
        expect(schema.$defs.preparedTransaction.properties).toEqual({
            template: { $ref: '#/$defs/template' },
        })
    })

    it('wraps create and exercises under display.formats', () => {
        expect(schema.$defs.display.required).toEqual(['formats'])
        expect(schema.$defs.display.additionalProperties).toBe(false)
        expect(schema.$defs.display.properties).toEqual({
            formats: { $ref: '#/$defs/formats' },
        })

        expect(Object.keys(schema.$defs.formats.properties)).toEqual([
            'create',
            'exercises',
        ])
        expect(schema.$defs.formats.anyOf).toEqual([
            { required: ['create'] },
            { required: ['exercises'] },
        ])
        expect(schema.$defs.formats.additionalProperties).toBe(false)
    })

    // The schema checks a path's root only. The step syntax is in the README,
    // and a processor enforces it, so malformed steps are not tested here.
    describe('path roots', () => {
        // JSON Schema patterns are ECMA-262 regular expressions with Unicode semantics
        const path = new RegExp(schema.$defs.path.pattern, 'u')
        const createPath = new RegExp(schema.$defs.createPath.pattern, 'u')

        it.each([
            '#.amount',
            '#.legs[]',
            '#.legs[].amount',
            '#.legs[0]',
            '#.legs[-1].amount',
            '#.legs[1:3]',
            '#.legs[:2]',
            '#.legs[-2:]',
            '#.legs[][0]',
            '#.meta["k"]',
            '#.items.length',
            '@.contract.owner',
            '@.contract.legs[]',
            '@.actAs',
            '@.consuming',
        ])('accepts %s', (p) => {
            expect(path.test(p)).toBe(true)
        })

        it.each([
            ['amount', 'a data path without #.'],
            ['#.', 'a root without a step'],
            ['@.contract', 'the contract root without a step'],
            ['@.contract.', 'the contract root without a step'],
            ['@.from', 'an ERC-7730 container name'],
            ['@.actAs[0]', 'a step after a container value'],
            ['$.metadata.enums.X', 'a path into the descriptor'],
        ])('rejects %s (%s)', (p) => {
            expect(path.test(p)).toBe(false)
        })

        it('allows on a create only #. paths and the container values of a create', () => {
            expect(createPath.test('#.legs[]')).toBe(true)
            expect(createPath.test('@.actAs')).toBe(true)
            expect(createPath.test('@.contract.owner')).toBe(false)
            expect(createPath.test('@.consuming')).toBe(false)
        })
    })
})
