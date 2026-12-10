// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { css } from 'lit'

// TODO: consider creating a common Card.ts web component
export const cardStyles = css`
    .wg-card {
        background: var(--wg-surface);
        border: 1px solid var(--wg-border);
        border-radius: var(--wg-radius-lg);
        box-shadow: var(--wg-shadow-sm);
        display: flex;
        flex-direction: column;
        gap: var(--wg-space-2);
        min-width: 0;
        transition:
            box-shadow 0.2s ease,
            border-color 0.2s ease,
            transform 0.2s ease;
    }

    .wg-card:hover {
        border-color: var(--wg-accent);
        box-shadow: var(--wg-shadow-md);
    }

    /* Read-only cards can't be opened, so don't highlight them */
    .wg-card.readonly:hover {
        border-color: var(--wg-border);
        box-shadow: var(--wg-shadow-sm);
    }

    .wg-badge {
        display: inline-flex;
        align-items: center;
        border-radius: var(--wg-radius-full);
        padding: 0.15rem 0.55rem;
        font-size: var(--wg-font-size-xs);
        font-weight: var(--wg-font-weight-semibold);
        letter-spacing: 0.04em;
        white-space: nowrap;
    }

    .network-card {
        background: var(--wg-surface);
        border: none;
        border-radius: 8px;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.06);
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
        min-width: 0;
    }

    .network-meta {
        color: var(--wg-text-secondary);
        margin-bottom: 0.5rem;
        word-break: break-all;
    }

    .network-desc {
        color: var(--wg-text-secondary);
        margin-bottom: 0.5rem;
        word-break: break-all;
    }
`
