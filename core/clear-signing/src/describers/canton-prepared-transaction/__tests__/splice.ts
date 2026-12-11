// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

// Captured Splice fixtures for splice-contracts.test.ts, and the reference descriptors those tests
// describe them with. Each fixture is a prepared transaction from a local Canton.

import allocationMultileg from '../../../../examples/transactions/allocation-multileg.json'
import { signWithReferenceKey } from '../../../testing/reference-key.ts'
import {
    parseDescriptor,
    parseDescriptorText,
    type Descriptor,
} from '../descriptor.ts'

interface Fixture {
    id: string
    preparedTransaction: string
    preparedTransactionHash: string
    hashingSchemeVersion: string
    /** Set when no descriptor words this root. The test requires the reason. */
    indescribable?: string
}

const fixtureFiles = import.meta.glob<Fixture>('./fixtures/splice/*.json', {
    eager: true,
    import: 'default',
})
const descriptorFiles = import.meta.glob(
    '../../../../examples/descriptors/splice/*.json',
    { eager: true, import: 'default', query: '?raw' }
) as Record<string, string>

// The two-leg allocation is also the input of examples/allocation.ts, so it lives with the examples.
const fixtures: Fixture[] = [...Object.values(fixtureFiles), allocationMultileg]

export const capturedIds = fixtures.map((f) => f.id)

export function captured(id: string): Fixture {
    const fixture = fixtures.find((f) => f.id === id)
    if (!fixture) throw new Error(`no captured fixture '${id}'`)
    return fixture
}

export const spliceDescriptors: Descriptor[] = Object.values(
    descriptorFiles
).map((text) => parseDescriptorText(text))

/**
 * `descriptor`, bound to `packageId`: a capture prepared on another version of the package.
 * The package id is covered by the signature, so the result is signed again.
 */
export async function rebind(
    descriptor: Descriptor,
    packageId: string
): Promise<Descriptor> {
    const copy = {
        ...descriptor,
        context: {
            preparedTransaction: {
                template: {
                    ...descriptor.context.preparedTransaction.template,
                    packageId,
                },
            },
        },
    }
    delete copy.signatures
    return parseDescriptor(await signWithReferenceKey(copy))
}

// The parties the fixtures were prepared with.
const PARTICIPANT =
    '1220d44fc1c3ba0b5bdf7b956ee71bc94ebe2d23258dc268fdf0824fbaeff2c61424'
export const ALICE = `csalice::${PARTICIPANT}`
export const BOB = `csbob::${PARTICIPANT}`
export const PROVIDER = `csprovider::${PARTICIPANT}`
