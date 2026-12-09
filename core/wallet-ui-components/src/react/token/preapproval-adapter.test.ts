// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { UtilityPreapprovalContract } from '@canton-network/core-token-standard-service'
import { describe, expect, it, vi } from 'vitest'

import { alice, amuletInstrument, bob } from './__tests__/fixtures.ts'
import {
    findRowInstrument,
    preapprovalCommand,
    readPreapprovalStatuses,
} from './preapproval-adapter.ts'
import { preapprovalRows } from './preapproval-rows.ts'

const gold = {
    ...amuletInstrument,
    admin: 'admin::1220',
    id: 'GLD',
    name: 'Gold',
    symbol: 'GLD',
    registryUrl: 'https://registry.example',
}

const approval = {
    contractId: 'gold-approval',
    templateId: 'template',
    synchronizerId: 'sync::1220',
    payload: {
        operator: bob,
        receiver: alice,
        instrumentAdmin: gold.admin,
        instrumentAllowances: [{ id: gold.id }],
    },
}

const allAssets = {
    ...approval,
    payload: { ...approval.payload, instrumentAllowances: [] },
}

function utilityReads(contracts: UtilityPreapprovalContract[]) {
    return {
        operator: vi.fn().mockResolvedValue(bob),
        list: vi.fn().mockResolvedValue(contracts),
    }
}

describe('findRowInstrument', () => {
    it('binds the action to the selected registry even when another lists the same instrument', () => {
        const other = { ...gold, registryUrl: 'https://other.example' }
        const selection = {
            registryPartyId: gold.admin,
            instrumentId: gold.id,
            registryUrl: gold.registryUrl + '/registry/',
        }

        expect(findRowInstrument([other, gold], selection)).toEqual(gold)
        expect(() => findRowInstrument([other], selection)).toThrow(
            'is not in the network'
        )
        expect(() => findRowInstrument([other, gold, gold], selection)).toThrow(
            'more than once'
        )
    })
})

describe('preapprovalCommand', () => {
    it('creates a utility preapproval for one asset and will not withdraw one that covers every asset', async () => {
        const utility = utilityReads([])
        const amuletSdk = vi.fn<() => Promise<never>>()
        const args = {
            kind: 'utility' as const,
            partyId: alice,
            instrument: gold,
            amuletSdk,
            utility,
        }

        const created = await preapprovalCommand({ ...args, enabled: true })
        expect(created?.[0]).toMatchObject({
            CreateCommand: { createArguments: approval.payload },
        })

        utility.list.mockResolvedValue([approval])
        await expect(
            preapprovalCommand({ ...args, enabled: true })
        ).resolves.toBeNull()
        await expect(
            preapprovalCommand({ ...args, enabled: false })
        ).resolves.toEqual([
            {
                ExerciseCommand: {
                    templateId: approval.templateId,
                    contractId: approval.contractId,
                    choice: 'TransferPreapproval_Withdraw',
                    choiceArgument: { actor: alice },
                },
            },
            [],
        ])

        utility.list.mockResolvedValue([allAssets])
        await expect(
            preapprovalCommand({ ...args, enabled: false })
        ).rejects.toThrow('covers other assets')
        expect(utility.operator).toHaveBeenCalledWith(gold.registryUrl)
        expect(amuletSdk).not.toHaveBeenCalled()
    })

    it('preserves disclosed contracts from an Amulet cancellation and does not write if scan cannot say', async () => {
        const fetchQuick = vi.fn().mockResolvedValue({})
        const cancel = vi
            .fn()
            .mockResolvedValue(['cancel', ['disclosure']] as const)
        const create = vi.fn().mockResolvedValue('create')
        const args = {
            kind: 'amulet' as const,
            enabled: false,
            partyId: alice,
            instrument: amuletInstrument,
            amuletSdk: async () => ({
                amulet: {
                    preapproval: { fetchQuick, command: { create, cancel } },
                },
            }),
            utility: utilityReads([]),
        }

        await expect(preapprovalCommand(args)).resolves.toEqual([
            'cancel',
            ['disclosure'],
        ])
        expect(cancel).toHaveBeenCalledExactlyOnceWith({
            parties: { receiver: alice },
        })

        fetchQuick.mockResolvedValue(undefined)
        await expect(
            preapprovalCommand({ ...args, enabled: true })
        ).rejects.toThrow("Couldn't read the Amulet preapproval")
        expect(create).not.toHaveBeenCalled()
        expect(args.utility.list).not.toHaveBeenCalled()
    })
})

it('keeps utility status usable when the Amulet read fails', async () => {
    const rows = preapprovalRows(
        new Map([
            [amuletInstrument.admin, [amuletInstrument]],
            [gold.admin, [gold]],
        ]),
        amuletInstrument.registryUrl
    )

    const statuses = await readPreapprovalStatuses({
        partyId: alice,
        rows,
        amulet: async () => {
            throw new Error('scan unavailable')
        },
        utility: utilityReads([allAssets]),
    })

    expect(statuses).toMatchObject([
        { kind: 'amulet', error: 'scan unavailable' },
        { kind: 'utility', enabled: true, coversOtherInstruments: true },
    ])
})
