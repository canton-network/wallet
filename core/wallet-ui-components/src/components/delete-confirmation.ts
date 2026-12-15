// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { css, html, nothing, type PropertyValues } from 'lit'
import { customElement, property, state } from 'lit/decorators.js'

import { BaseElement } from '../internal/base-element.ts'

/** Emitted when the user typed the confirmation and clicked the delete button */
export class DeleteConfirmEvent extends Event {
    constructor() {
        super('delete-confirm', { bubbles: true, composed: true })
    }
}

/**
 * The delete section at the end of an edit form. The delete button only
 * enables once the user typed `confirmValue`, usually the ID of what is
 * deleted. With `blockedReason`, the button stays disabled and the reason is
 * shown instead.
 */
export
@customElement('wg-delete-confirmation')
class WgDeleteConfirmation extends BaseElement {
    @property() accessor heading = ''
    /** What deleting does, e.g. what else is deleted with it */
    @property() accessor description = ''
    @property() accessor confirmValue = ''
    @property() accessor buttonLabel = 'Delete'
    @property() accessor blockedReason = ''

    @state() private accessor typed = ''

    static styles = [
        BaseElement.styles,
        css`
            :host {
                display: block;
                margin-top: var(--wg-space-8);
                padding-top: var(--wg-space-6);
                border-top: 1px solid var(--wg-border);
            }

            h4 {
                margin: 0 0 var(--wg-space-2);
                font-size: var(--wg-font-size-base);
                font-weight: var(--wg-font-weight-bold);
                color: var(--wg-text);
            }

            .desc {
                display: block;
                margin: 0 0 var(--wg-space-4);
                font-size: var(--wg-font-size-sm);
                color: var(--wg-text-secondary);
            }

            .confirm-input {
                max-width: 24rem;
                margin-bottom: var(--wg-space-3);
                border: 1px solid var(--wg-input-border);
                border-radius: 4px;
                background: var(--wg-input-bg);
                color: var(--wg-input-text);
                padding: 12px 14px;
            }

            .confirm-input:focus {
                border-color: var(--wg-input-border-focus);
                box-shadow: 0 0 0 3px rgba(var(--wg-accent-rgb), 0.12);
            }

            button {
                display: inline-flex;
                align-items: center;
                gap: var(--wg-space-1);
                border: 1px solid var(--wg-error);
                border-radius: var(--wg-radius-full);
                background: transparent;
                color: var(--wg-error);
                font-size: var(--wg-font-size-sm);
                font-weight: var(--wg-font-weight-semibold);
                padding: 0.4rem 1rem;
                cursor: pointer;
                transition:
                    background 0.2s ease,
                    color 0.2s ease;
            }

            button:hover:not(:disabled) {
                background: rgba(var(--wg-error-rgb), 0.08);
            }

            button:disabled {
                opacity: 0.5;
                cursor: not-allowed;
            }
        `,
    ]

    protected willUpdate(changed: PropertyValues<this>) {
        // A confirmation typed for one entry doesn't confirm another
        if (changed.has('confirmValue')) this.typed = ''
    }

    render() {
        const blocked = this.blockedReason !== ''
        return html`
            <h4>${this.heading}</h4>
            <p class="desc">
                ${blocked ? this.blockedReason : this.description}
            </p>
            ${
                blocked
                    ? nothing
                    : html`
                          <label class="desc" for="confirmation"
                              >Type <code>${this.confirmValue}</code> to
                              confirm.</label
                          >
                          <input
                              id="confirmation"
                              class="form-control confirm-input"
                              autocomplete="off"
                              spellcheck="false"
                              .value=${this.typed}
                              @input=${(e: InputEvent) => {
                                  this.typed = (
                                      e.target as HTMLInputElement
                                  ).value
                              }}
                          />
                      `
            }
            <div>
                <button
                    type="button"
                    ?disabled=${blocked || this.typed !== this.confirmValue}
                    @click=${() => this.dispatchEvent(new DeleteConfirmEvent())}
                >
                    ${this.buttonLabel}
                </button>
            </div>
        `
    }
}
