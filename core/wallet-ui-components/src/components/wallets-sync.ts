// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { css, html } from 'lit'
import { customElement, property } from 'lit/decorators.js'

import { refreshIcon } from '../icons/index.ts'
import { BaseElement } from '../internal/base-element.ts'
import './tooltip.ts'

export class WalletsSyncEvent extends Event {
    constructor() {
        super('wallets-sync', { bubbles: true, composed: true })
    }
}

/**
 * Refresh button for the parties list. It only reports clicks: the page does
 * the sync, shows the result and refreshes the wallets.
 */
export
@customElement('wg-wallets-sync')
class WgWalletsSync extends BaseElement {
    static styles = [
        BaseElement.styles,
        css`
            :host {
                display: inline-flex;
                align-items: center;
                line-height: 1;
                vertical-align: middle;
            }

            .sync-button {
                border: none;
                background: transparent;
                color: var(--wg-text-secondary);
                display: inline-flex;
                align-items: center;
                justify-content: center;
                width: 2rem;
                height: 2rem;
                padding: 0;
                line-height: 1;
                border-radius: var(--wg-radius-full);
                transition:
                    color 0.2s ease,
                    background-color 0.2s ease,
                    transform 0.2s ease;
            }

            /* Neutral, so the accent color only means there are changes */
            .sync-button:hover:not(:disabled) {
                color: var(--wg-text);
                background: var(--wg-icon-bg);
            }

            .sync-button.out-of-sync:hover:not(:disabled) {
                color: var(--wg-accent);
                background: rgba(var(--wg-accent-rgb), 0.1);
            }

            .sync-button:disabled {
                opacity: 0.5;
                cursor: not-allowed;
            }

            .sync-button.out-of-sync {
                color: var(--wg-accent);
            }

            .sync-icon {
                width: 1rem;
                height: 1rem;
                display: inline-flex;
                align-items: center;
                justify-content: center;
            }

            .sync-icon.spinning {
                animation: spin 1s linear infinite;
            }

            @keyframes spin {
                from {
                    transform: rotate(0deg);
                }
                to {
                    transform: rotate(360deg);
                }
            }
        `,
    ]

    /** Highlights the button to show that there are changes to sync */
    @property({ type: Boolean }) accessor syncNeeded = false
    /** Shows a spinner and disables the button while a sync is in progress */
    @property({ type: Boolean }) accessor syncing = false
    /** Disables the button, e.g. while there is no API client yet */
    @property({ type: Boolean }) accessor disabled = false

    private onClick = () => {
        this.dispatchEvent(new WalletsSyncEvent())
    }

    protected render() {
        const title = this.syncing
            ? 'Syncing parties...'
            : this.syncNeeded
              ? 'Refresh parties (changes available)'
              : 'Refresh parties'

        return html`
            <wg-tooltip .text=${title} placement="bottom">
                <button
                    class="sync-button ${this.syncNeeded ? 'out-of-sync' : ''}"
                    .disabled=${this.disabled || this.syncing}
                    @click=${this.onClick}
                    aria-label=${title}
                >
                    <span class="sync-icon ${this.syncing ? 'spinning' : ''}">
                        ${refreshIcon}
                    </span>
                </button>
            </wg-tooltip>
        `
    }
}
