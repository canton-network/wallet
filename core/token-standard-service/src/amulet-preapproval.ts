// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { PartyId } from '@canton-network/core-types'

import type { ExerciseCommand } from './types.ts'

/**
 * Cancels the receiver's Amulet `TransferPreapproval`, as scan returned it,
 * acting as the receiver. Needs no disclosed contracts.
 */
export function amuletPreapprovalCancelCommand(
    contract: { template_id: string; contract_id: string },
    receiver: PartyId
): { ExerciseCommand: ExerciseCommand } {
    return {
        ExerciseCommand: {
            templateId: contract.template_id,
            contractId: contract.contract_id,
            choice: 'TransferPreapproval_Cancel',
            choiceArgument: { p: receiver },
        },
    }
}
