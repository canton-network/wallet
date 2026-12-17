// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type {
    ClearSigningResult,
    SigningPayload,
} from '@canton-network/core-clear-signing-lib'

/**
 * Where a descriptor is stored and found: the payload kind it applies to, and what it is bound to.
 * The binding key is named by the kind's describer and is unique within the kind. For
 * `canton-prepared-transaction` it is `packageId:moduleName:entityName`.
 */
export interface DescriptorBinding {
    kind: string
    bindingKey: string
}

/** The outcome of checking a descriptor text before it is stored. */
export type DescriptorCheck =
    | { ok: true; binding: DescriptorBinding }
    | { ok: false; problems: string[] }

/**
 * Describes the payloads of one kind with the descriptors written for that kind. A describer owns
 * its descriptor schema, how a descriptor binds to a payload, and how values are shown.
 */
export interface Describer {
    /** The `kind` of the payloads this describer describes. */
    readonly kind: string

    /**
     * Describes `payload`, whose `kind` is {@link Describer.kind}, with the descriptors that apply
     * to it. A descriptor that is not of this kind's schema is ignored.
     *
     * @throws ClearSignError when the payload cannot be described at all
     */
    describe(
        payload: SigningPayload,
        descriptors: readonly string[]
    ): Promise<ClearSigningResult>

    /** Whether `descriptorText` names this kind's descriptor schema. Read leniently, never throws. */
    supportsDescriptor(descriptorText: string): boolean

    /**
     * Whether `descriptorText` can be stored: it parses, it is valid and every signature on it
     * verifies. Whether the signing keys are trusted is decided when a payload is described.
     */
    checkDescriptor(descriptorText: string): Promise<DescriptorCheck>
}

/** Finds the describer for a payload kind or a descriptor. */
export interface DescriberRegistry {
    /** The describer for payloads of `kind`, or undefined when no describer supports it. */
    getDescriberByKind(kind: string): Describer | undefined

    /** The describer whose descriptor schema `descriptorText` names, or undefined. */
    getDescriberForDescriptor(descriptorText: string): Describer | undefined
}
