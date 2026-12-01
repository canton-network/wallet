// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { TokenStandardService } from '@canton-network/core-token-standard-service'
import {
    allocationRequestsQueryOptions,
    allocationsQueryOptions,
    allocationRequests as v1AllocationRequests,
    pendingTransfersQueryOptions,
    pendingTransfersV2QueryOptions,
    useTokenContext,
} from '@canton-network/core-wallet-ui-components/react/token'
import type {
    ActionItem,
    AllocationActionItem,
    TransferActionItem,
} from '@components/types'
import { useQuery } from '@tanstack/react-query'
import { getExpiryTime } from '@utils/date-format'
import {
    toAllocationInstructionV2Items,
    toAllocationRequestV2Items,
    toAllocationV2Items,
} from '@utils/v2-allocation-items'
import { useMemo } from 'react'

import {
    useAllocationInstructionsV2QueryOptions,
    useAllocationRequestsV2QueryOptions,
    useAllocationsV2QueryOptions,
} from './query-options.ts'
import { usePrimaryAccount } from './useAccounts.ts'

export interface OfferItemsResult {
    items: ActionItem[]
    isLoading: boolean
    isError: boolean
    error: Error | null
}

const expiryTime = (item: ActionItem) =>
    item.expiry ? getExpiryTime(item.expiry) : Number.POSITIVE_INFINITY

function compareOfferItemsByExpiry(left: ActionItem, right: ActionItem) {
    const leftExpiry = expiryTime(left)
    const rightExpiry = expiryTime(right)
    const now = Date.now()
    const leftExpired = leftExpiry < now
    const rightExpired = rightExpiry < now
    if (leftExpired !== rightExpired) {
        return leftExpired ? 1 : -1
    }
    if (leftExpiry === rightExpiry) return 0
    return leftExpiry - rightExpiry
}

export function useOfferItems(): OfferItemsResult {
    const primaryParty = usePrimaryAccount()?.partyId
    const { client } = useTokenContext()

    // Offers combine transfers (v1 and v2), v1 allocation requests, and v2 allocation requests, allocations, and instructions
    const pendingTransfers = useQuery(
        pendingTransfersQueryOptions({ client, partyId: primaryParty })
    )
    const pendingTransfersV2 = useQuery(
        pendingTransfersV2QueryOptions({ client, partyId: primaryParty })
    )

    const allocationRequests = useQuery(
        allocationRequestsQueryOptions({ client, partyId: primaryParty })
    )
    const allocations = useQuery(
        allocationsQueryOptions({ client, partyId: primaryParty })
    )

    const allocationRequestsV2 = useQuery(
        useAllocationRequestsV2QueryOptions(primaryParty)
    )
    const allocationsV2 = useQuery(useAllocationsV2QueryOptions(primaryParty))
    const allocationInstructionsV2 = useQuery(
        useAllocationInstructionsV2QueryOptions(primaryParty)
    )

    const items = useMemo(() => {
        if (!primaryParty) return []

        const offerItems: ActionItem[] = []

        const transfersByCid = new Map<string, TransferActionItem>()
        // Normalize transfer instruction contracts into the shared ActionItem shape used by the UI.
        for (const contract of pendingTransfers.data ?? []) {
            const view = contract.interfaceViewValue
            if (!view?.status) continue
            const transfer = view.transfer
            const tag: string | undefined = view.status.tag
            const memo =
                transfer?.meta?.values?.[TokenStandardService.MEMO_KEY] ?? ''

            const transferItem: TransferActionItem = {
                kind: 'transfer',
                contractId: contract.contractId,
                currentPartyId: primaryParty,
                tag,
                type:
                    tag === undefined || tag?.startsWith('Transfer')
                        ? 'Transfer'
                        : tag,
                date: transfer.requestedAt,
                expiry: transfer.executeBefore,
                message: memo,
                sender: transfer.sender,
                receiver: transfer.receiver,
                instrumentId: transfer.instrumentId,
                amount: transfer.amount,
                versions: ['v1'],
            }
            transfersByCid.set(contract.contractId, transferItem)
        }

        for (const contract of pendingTransfersV2.data ?? []) {
            const view = contract.interfaceViewValue
            const transfer = view.transfer
            const existing = transfersByCid.get(contract.contractId)
            if (existing) {
                existing.versions.push('v2')
                existing.senderAccount = transfer.sender
                existing.receiverAccount = transfer.receiver
                existing.availableActions = view.availableActions
                continue
            }

            const transferItem: TransferActionItem = {
                kind: 'transfer',
                contractId: contract.contractId,
                currentPartyId: primaryParty,
                tag: undefined,
                type: 'Transfer',
                date: transfer.requestedAt,
                expiry: transfer.executeBefore,
                message:
                    transfer.meta?.values?.[TokenStandardService.MEMO_KEY] ??
                    '',
                sender: transfer.sender.owner ?? '',
                receiver: transfer.receiver.owner ?? '',
                instrumentId: transfer.instrumentId,
                amount: transfer.amount,
                senderAccount: transfer.sender,
                receiverAccount: transfer.receiver,
                availableActions: view.availableActions,
                versions: ['v2'],
            }
            transfersByCid.set(contract.contractId, transferItem)
        }

        offerItems.push(...transfersByCid.values())

        const v2RequestItems = toAllocationRequestV2Items(
            allocationRequestsV2.data ?? [],
            primaryParty
        )
        const v2InstructionItems = toAllocationInstructionV2Items(
            allocationInstructionsV2.data ?? [],
            primaryParty
        )
        const v2RequestCids = new Set(v2RequestItems.map((i) => i.contractId))

        const allocationCidsShownOnV1Requests = new Set<string>()

        const v1Requests = v1AllocationRequests(
            primaryParty,
            allocationRequests.data ?? [],
            allocations.data ?? []
        )
        for (const request of v1Requests) {
            if (v2RequestCids.has(request.contractId)) continue

            const { settlement, transferLegs } = request

            for (const leg of transferLegs) {
                for (const allocation of leg.allocations) {
                    allocationCidsShownOnV1Requests.add(allocation.contractId)
                }
            }

            offerItems.push({
                kind: 'allocation',
                contractId: request.contractId,
                currentPartyId: primaryParty,
                expiry: settlement.allocateBefore,
                settlement,
                transferLegs,
            } satisfies AllocationActionItem)
        }

        const v2AllocationItems = toAllocationV2Items(
            allocationsV2.data ?? [],
            primaryParty
        ).filter(
            (item) => !allocationCidsShownOnV1Requests.has(item.contractId)
        )

        offerItems.push(
            ...v2RequestItems,
            ...v2InstructionItems,
            ...v2AllocationItems
        )

        // Show active items closest to expiry first, with expired items last.
        return [...offerItems].sort(compareOfferItemsByExpiry)
    }, [
        pendingTransfers.data,
        pendingTransfersV2.data,
        allocationRequests.data,
        allocations.data,
        allocationInstructionsV2.data,
        allocationRequestsV2.data,
        allocationsV2.data,
        primaryParty,
    ])

    const queries = [
        pendingTransfers,
        pendingTransfersV2,
        allocations,
        allocationRequests,
        allocationInstructionsV2,
        allocationRequestsV2,
        allocationsV2,
    ]
    const error = queries.find((q) => q.error)?.error ?? null
    return {
        items,
        isLoading: queries.some((q) => q.isLoading),
        isError: error != null,
        error,
    }
}
