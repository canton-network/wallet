// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { createComponent, type EventName } from '@lit/react'
import React from 'react'

import {
    WgScopeReview as WgScopeReviewElement,
    type ScopeReviewApproveEvent,
    type ScopeReviewDenyEvent,
} from '../../components/scope-review.ts'

export type { ScopeReviewApproveEvent, ScopeReviewDenyEvent }

export const ScopeReview = createComponent({
    tagName: 'wg-scope-review',
    elementClass: WgScopeReviewElement,
    react: React,
    events: {
        onApprove: 'scope-review-approve' as EventName<ScopeReviewApproveEvent>,
        onDeny: 'scope-review-deny' as EventName<ScopeReviewDenyEvent>,
    },
})
