// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { css, html, nothing, type TemplateResult } from 'lit'
import { customElement, property } from 'lit/decorators.js'

import { BaseElement } from '../internal/base-element.ts'
import {
    scopeReviewReasons,
    diffScopes,
    grantedDappScopes,
    isCantonScope,
    type ScopeReviewInput,
    type ScopeReviewReason,
} from '../logic/scopes.ts'
import './scope-diff.ts'
import './scope-list.ts'

/** Emitted when the user approves handing the access token to the dApp */
export class ScopeReviewApproveEvent extends Event {
    constructor() {
        super('scope-review-approve', { bubbles: true, composed: true })
    }
}

/** Emitted when the user refuses to hand the access token to the dApp */
export class ScopeReviewDenyEvent extends Event {
    constructor() {
        super('scope-review-deny', { bubbles: true, composed: true })
    }
}

const REASONS: Record<
    ScopeReviewReason,
    (origin: TemplateResult) => TemplateResult
> = {
    'full-access': (origin) =>
        html`None of the requested scopes were granted, so ${origin} gets full
        ledger access instead of the limited access it requested.`,
    'limited-access': (origin) =>
        html`${origin} requested full ledger access, but was only granted the
        scopes below, so it may not work as expected.`,
    'extra-scopes': (origin) =>
        html`${origin} was granted scopes it didn't request.`,
    'missing-scopes': (origin) =>
        html`${origin} wasn't granted all the scopes it requested, so it may not
        work as expected.`,
}

/**
 * Asks the user to approve an issued access token whose ledger access scopes differ from the ones the dApp requested,
 * before the token is handed to the dApp. Use {@link scopeReviewReasons} to decide whether it's needed.
 */
export
@customElement('wg-scope-review')
class WgScopeReview extends BaseElement {
    @property({ type: String }) accessor origin = ''
    /** Scopes the dApp requested */
    @property({ type: Array }) accessor requestedScopes: string[] = []
    /** Scopes in the issued access token */
    @property({ type: Array }) accessor grantedScopes: string[] = []
    /** Scopes the network itself asks for, expected in the token on top of the requested ones */
    @property({ type: Array }) accessor networkScopes: string[] = []
    /** Disables both buttons while the decision is processed */
    @property({ type: Boolean }) accessor busy = false

    static styles = [
        BaseElement.styles,
        css`
            :host {
                display: block;
            }

            .review {
                width: min(560px, 100%);
                margin: 0 auto;
                padding: var(--wg-space-6) var(--wg-space-4);
            }

            .actions {
                display: flex;
                gap: var(--wg-space-3);
            }

            .actions .btn {
                flex: 1 1 0;
            }
        `,
    ]

    private get input(): ScopeReviewInput {
        return {
            requested: this.requestedScopes,
            granted: this.grantedScopes,
            networkScopes: this.networkScopes,
        }
    }

    private renderGranted(origin: TemplateResult) {
        const granted = grantedDappScopes(this.input).filter(isCantonScope)
        if (!granted.length) {
            return nothing
        }
        return html`<div class="alert alert-info mb-3">
            <p class="mb-2">
                The access token gives ${origin} these ledger access scopes:
            </p>
            <wg-scope-list .scopes=${granted}></wg-scope-list>
        </div>`
    }

    protected render() {
        const origin = html`<strong class="text-break"
            >${this.origin || 'This dApp'}</strong
        >`
        const reasons = scopeReviewReasons(this.input)

        return html`<section class="review">
            <h1 class="h4 fw-bold mb-3">Review dApp access</h1>
            <p class="mb-2">
                The access token's ledger access scopes differ from the ones the
                dApp requested. Approve only if you accept the access below.
            </p>
            <ul class="mb-3">
                ${reasons.map((reason) => html`<li>${REASONS[reason](origin)}</li>`)}
            </ul>
            ${this.renderGranted(origin)}
            <wg-scope-diff .diff=${diffScopes(this.input)}></wg-scope-diff>
            <div class="actions mt-3">
                <button
                    type="button"
                    class="btn btn-outline-danger rounded-pill"
                    ?disabled=${this.busy}
                    @click=${() => this.dispatchEvent(new ScopeReviewDenyEvent())}
                >
                    Deny
                </button>
                <button
                    type="button"
                    class="btn btn-primary rounded-pill"
                    ?disabled=${this.busy}
                    @click=${() =>
                        this.dispatchEvent(new ScopeReviewApproveEvent())}
                >
                    Approve
                </button>
            </div>
        </section>`
    }
}
