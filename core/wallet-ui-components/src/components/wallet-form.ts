// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { WalletType } from '@canton-network/core-types'
import type {
    Key,
    SigningProviderId,
} from '@canton-network/core-wallet-user-rpc-client'
import { css, html, nothing, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'

import { BaseElement } from '../internal/base-element.ts'
import type { SigningProviderOption } from '../signing-providers.ts'

export class SigningProviderChangeEvent extends Event {
    constructor(public signingProviderId: SigningProviderId) {
        super('signing-provider-change', { bubbles: true, composed: true })
    }
}

export abstract class WgWalletForm extends BaseElement {
    protected abstract onSubmit: (event: SubmitEvent) => void | Promise<void>
    protected abstract submittingLabel: string
    protected abstract submitLabel: string
    protected abstract submittingMessage: string
    protected abstract get formFields(): TemplateResult
    protected abstract get isLoading(): boolean
    protected abstract get submitDisabled(): boolean

    @property({ type: Array })
    accessor signingProviders: SigningProviderOption[] = []
    @property({ type: Boolean }) accessor signingProvidersLoading = false
    @property({ type: String }) accessor signingProvidersLoadingLabel =
        'Loading signing providers...'
    @property({ type: String }) accessor noSigningProvidersLabel =
        'No signing providers available'
    @property({ type: Boolean }) accessor submitting = false
    @property({ type: Boolean }) accessor publicKeysLoading = false
    @property({ type: Array }) accessor publicKeys: Key[] = []
    /** Where the wallet runs, which changes how some signing providers are described */
    @property() accessor walletType: WalletType = WalletType.Remote

    protected get hasNoSigningProviders(): boolean {
        return (
            !this.signingProvidersLoading && this.signingProviders.length === 0
        )
    }

    static styles = [
        BaseElement.styles,
        css`
            :host {
                display: block;
            }

            .form-fields {
                gap: var(--wg-space-4);
            }

            .field-group {
                gap: var(--wg-space-2);
            }

            .field-label {
                font-size: var(--wg-font-size-sm);
                font-weight: var(--wg-font-weight-medium);
                color: var(--wg-text-secondary);
                line-height: var(--wg-line-height-tight);
            }

            .required {
                color: var(--wg-label-required-color);
            }

            .field-control {
                width: 100%;
                border: 1px solid var(--wg-input-border);
                border-radius: 4px;
                background: var(--wg-input-bg);
                color: var(--wg-input-text);
                padding: 12px 14px;
            }

            .field-control::placeholder {
                color: var(--wg-input-placeholder);
            }

            .field-control:focus {
                border-color: var(--wg-input-border-focus);
                box-shadow: 0 0 0 3px rgba(var(--wg-accent-rgb), 0.12);
            }

            .field-control:disabled {
                background: rgba(var(--wg-shade-rgb), 0.04);
                color: var(--wg-text-secondary);
                opacity: 1;
            }

            .select-wrap {
                position: relative;
            }

            .select-wrap .field-control {
                padding-right: 40px;
                appearance: none;
                -webkit-appearance: none;
            }

            .select-chevron {
                position: absolute;
                top: 50%;
                right: 12px;
                transform: translateY(-50%);
                color: var(--wg-text-secondary);
                pointer-events: none;
                display: inline-flex;
            }

            /* wg-key-picker renders into this shadow root, so it styles here */
            wg-key-picker {
                display: block;
            }

            .spinner {
                left: 1em;
                transform: translateY(-50%);
            }

            .key-options {
                position: absolute;
                top: calc(100% + 4px);
                left: 0;
                right: 0;
                z-index: 10;
                max-height: 16rem;
                overflow-y: auto;
                margin: 0;
                padding: var(--wg-space-1) 0;
                list-style: none;
                border: 1px solid var(--wg-border);
                border-radius: var(--wg-radius-md);
                background: var(--wg-surface);
                box-shadow: var(--wg-shadow-md);
            }

            .key-options.above {
                top: auto;
                bottom: calc(100% + 4px);
            }

            .key-option {
                display: flex;
                align-items: baseline;
                gap: var(--wg-space-2);
                padding: var(--wg-space-2) 14px;
                cursor: pointer;
            }

            .key-option-name {
                flex: 1;
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .key-option-key {
                flex: none;
                color: var(--wg-text-secondary);
                font-family: var(--bs-font-monospace);
                font-size: var(--wg-font-size-sm);
                font-weight: normal;
            }

            .key-option.active {
                background: var(--wg-surface-hover);
            }

            .key-option[aria-selected='true'] {
                font-weight: var(--wg-font-weight-medium);
            }

            .key-options-empty {
                padding: var(--wg-space-2) 14px;
                color: var(--wg-text-secondary);
            }

            .key-details {
                display: flex;
                flex-direction: column;
            }

            .key-detail {
                display: flex;
                align-items: center;
                gap: var(--wg-space-2);
                min-width: 0;
                color: var(--wg-text-secondary);
                font-size: var(--wg-font-size-sm);
            }

            .key-detail-label {
                flex: none;
            }

            .key-detail-value {
                white-space: nowrap;
                font-family: var(--bs-font-monospace);
            }

            .primary-row {
                display: flex;
                align-items: center;
                gap: var(--wg-space-2);
                margin-top: var(--wg-space-1);
                padding: 0;
                border: none;
                background: transparent;
            }

            .form-check-input {
                accent-color: var(--wg-primary);
                margin: 0;
                flex: 0 0 auto;
            }

            .primary-row .form-check-input {
                float: none;
                margin-left: 0;
            }

            .form-check-input:focus {
                box-shadow: 0 0 0 3px rgba(var(--wg-accent-rgb), 0.12);
            }

            .primary-label {
                color: var(--wg-text-secondary);
                font-size: var(--wg-font-size-sm);
                font-weight: var(--wg-font-weight-medium);
            }

            .submit-wrap {
                gap: var(--wg-space-3);
            }

            .submit-button {
                min-height: 44px;
            }

            .loading-message {
                margin: 0;
                color: var(--wg-text-secondary);
                font-size: var(--wg-font-size-sm);
                text-align: center;
            }
        `,
    ]

    protected render() {
        return html`
            <form class="d-flex flex-column h-100" @submit=${this.onSubmit}>
                <div class="form-fields d-flex flex-column">
                    ${this.formFields}
                </div>

                <div class="submit-wrap mt-auto pt-3 d-flex flex-column">
                    <button
                        class="submit-button btn btn-primary rounded-pill w-100 d-inline-flex align-items-center justify-content-center gap-2"
                        ?disabled=${this.isLoading || this.submitDisabled}
                        type="submit"
                    >
                        ${
                            this.submitting
                                ? html`<span
                                      class="spinner-border spinner-border-sm"
                                      aria-hidden="true"
                                  ></span>`
                                : nothing
                        }
                        ${
                            this.submitting
                                ? this.submittingLabel
                                : this.submitLabel
                        }
                    </button>

                    ${
                        this.submitting
                            ? html`<p
                                  class="loading-message"
                                  role="status"
                                  aria-live="polite"
                              >
                                  ${this.submittingMessage}
                              </p>`
                            : nothing
                    }
                </div>
            </form>
        `
    }
}
