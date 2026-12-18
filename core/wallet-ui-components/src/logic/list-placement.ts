// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

// Framework-agnostic: nothing in here may import Lit, React or any CSS.

export type ListSide = 'below' | 'above'

export interface ListPlacement {
    side: ListSide
    /** The most the list may be tall, in pixels, to stay in the viewport */
    maxHeight: number
}

// Kept free between the list and the viewport's edge
const VIEWPORT_MARGIN = 8
// Below this, a list shows too little to use, so it overflows the viewport
const MIN_HEIGHT = 96

/**
 * Where a list that opens from a field fits, as in a small browser popup: below
 * the field when it fits there or below has the more room, otherwise above.
 * A list that is already open keeps its side, so it doesn't jump as it is
 * filtered.
 */
export function listPlacement(
    field: { top: number; bottom: number },
    viewportHeight: number,
    listHeight: number,
    keepSide?: ListSide
): ListPlacement {
    const roomBelow = viewportHeight - field.bottom - VIEWPORT_MARGIN
    const roomAbove = field.top - VIEWPORT_MARGIN
    const side =
        keepSide ??
        (roomBelow >= listHeight || roomBelow >= roomAbove ? 'below' : 'above')
    return {
        side,
        maxHeight: Math.max(
            side === 'below' ? roomBelow : roomAbove,
            MIN_HEIGHT
        ),
    }
}
