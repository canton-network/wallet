// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { css, html, nothing, type TemplateResult } from 'lit'
import { customElement, property } from 'lit/decorators.js'

import { BaseElement } from '../internal/base-element.ts'
import {
    reviewedScopes,
    scopeReviewState,
    type ScopeReviewContext,
    type ScopeReviewState,
    type ScopesSupport,
} from '../logic/scopes.ts'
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

type OriginTemplate = (origin: TemplateResult) => TemplateResult

const STATES: Record<
    ScopeReviewState,
    {
        variant: 'danger' | 'warning' | 'info'
        headline: OriginTemplate
        why: OriginTemplate
        hint?: string
    }
> = {
    'as-requested': {
        variant: 'info',
        headline: (origin) =>
            html`${origin} will get the access scopes it requested`,
        why: () => html`Only the scopes below.`,
    },
    'full-access': {
        variant: 'danger',
        headline: (origin) => html`${origin} will get full ledger access`,
        why: () =>
            html`None of the requested scopes are in the access token, so its
            access isn't limited.`,
    },
    'more-access': {
        variant: 'danger',
        headline: (origin) =>
            html`${origin} will get more access than it requested`,
        why: (origin) =>
            html`The access token has scopes ${origin} didn't request.`,
    },
    'different-access': {
        variant: 'danger',
        headline: (origin) =>
            html`${origin} will get different access than it requested`,
        why: () => html`Some scopes are added and some are missing.`,
    },
    'less-access': {
        variant: 'warning',
        headline: (origin) =>
            html`${origin} will get less access than it requested`,
        why: () => html`It may not work as expected.`,
        hint: 'The identity provider may not allow these scopes. Ask your network operator.',
    },
    'limited-access': {
        variant: 'warning',
        headline: (origin) => html`${origin}'s access will be limited`,
        why: () =>
            html`It requested full ledger access, but only got the scopes below.`,
    },
    unrestricted: {
        variant: 'warning',
        headline: (origin) => html`${origin} will get full ledger access`,
        why: () => html`It didn't request any scopes.`,
    },
    unsupported: {
        variant: 'danger',
        headline: (origin) => html`${origin} will get full ledger access`,
        why: () =>
            html`The validator doesn't support access scopes yet, so the
            requested scopes aren't enforced.`,
        hint: 'Access scopes need Canton 3.8 or later on the validator.',
    },
    unconfirmed: {
        variant: 'warning',
        headline: () =>
            html`Wallet Gateway can't confirm the validator enforces these
            scopes`,
        why: (origin) =>
            html`It couldn't check the validator's Ledger API version. If the
            validator doesn't support scopes, ${origin} gets full ledger access.`,
    },
}

/**
 * Asks the user to approve the ledger access an issued access token gives a dApp, before the token is handed to it.
 * Use {@link scopeReviewState} to decide whether it's needed.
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
    /** Whether the network's ledger enforces token scopes. Unknown until it's checked */
    @property({ type: String }) accessor scopesSupport: ScopesSupport =
        'unknown'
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

    private get input(): ScopeReviewContext {
        return {
            requested: this.requestedScopes,
            granted: this.grantedScopes,
            networkScopes: this.networkScopes,
            scopesSupport: this.scopesSupport,
        }
    }

    private renderOutcome(
        origin: TemplateResult,
        state: ScopeReviewState | undefined
    ) {
        if (!state) {
            return html`<h1 class="h5 fw-bold mb-3">Review dApp access</h1>`
        }
        const { variant, headline, why } = STATES[state]
        return html`<div class="alert alert-${variant} mb-3">
            <h1 class="h5 fw-bold mb-1">${headline(origin)}</h1>
            <p class="mb-0">${why(origin)}</p>
        </div>`
    }

    protected render() {
        const origin = html`<strong class="text-break"
            >${this.origin || 'This dApp'}</strong
        >`
        const { scopes, unrecognized } = reviewedScopes(this.input)
        const state = scopeReviewState(this.input)
        const hint = state && STATES[state].hint

        return html`<section class="review">
            ${this.renderOutcome(origin, state)}
            ${
                scopes.length
                    ? html`<h2 class="h6 fw-bold mb-2">Ledger access scopes</h2>
                          <wg-scope-list
                              .scopes=${scopes.map(({ scope }) => scope)}
                              .statuses=${Object.fromEntries(
                                  scopes.map(({ scope, status }) => [
                                      scope,
                                      status,
                                  ])
                              )}
                          ></wg-scope-list>`
                    : nothing
            }
            ${
                unrecognized.length
                    ? html`<h2 class="h6 fw-bold mt-3 mb-2">
                              Unrecognized scopes
                          </h2>
                          <wg-scope-list
                              .scopes=${unrecognized}
                          ></wg-scope-list>
                          <p class="small text-body-secondary mt-2 mb-0">
                              They may have no effect, or an effect Wallet
                              Gateway can't describe.
                          </p>`
                    : nothing
            }
            ${hint ? html`<p class="small mt-3 mb-0">${hint}</p>` : nothing}
            <div class="actions mt-4">
                <button
                    type="button"
                    class="btn btn-outline-secondary rounded-pill"
                    ?disabled=${this.busy}
                    @click=${() => this.dispatchEvent(new ScopeReviewDenyEvent())}
                >
                    Cancel
                </button>
                <button
                    type="button"
                    class="btn btn-primary rounded-pill"
                    ?disabled=${this.busy}
                    @click=${() =>
                        this.dispatchEvent(new ScopeReviewApproveEvent())}
                >
                    Connect
                </button>
            </div>
            <p class="small text-body-secondary mt-2 mb-0">
                If you cancel, ${origin} won't be connected. You can log in
                again.
            </p>
        </section>`
    }
}
