// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { PartyId } from '@canton-network/core-types'
import type {
    Key,
    SigningProviderId,
} from '@canton-network/core-wallet-user-rpc-client'
import { css, html, nothing } from 'lit'
import { customElement, property } from 'lit/decorators.js'

import { chevronDownIcon } from '../icons/index.ts'
import {
    signingProviderHint,
    signingProviderLabel,
} from '../signing-providers.ts'
import { SigningProviderChangeEvent, WgWalletForm } from './wallet-form.ts'

export class WalletEditEvent extends Event {
    constructor(
        public partyId: PartyId,
        public signingProviderId: SigningProviderId,
        public publicKey: Key['publicKey']
    ) {
        super('wallet-edit', { bubbles: true, composed: true })
    }
}

export
@customElement('wg-wallet-edit-form')
class WgWalletEditForm extends WgWalletForm {
    protected readonly submitLabel = 'Edit'
    protected readonly submittingLabel = 'Editing...'
    protected readonly submittingMessage = 'Editing party, please wait...'

    @property() accessor partyId = ''
    @property() accessor selectedPublicKey = ''
    @property() accessor selectedSigningProvider = ''
    @property({ type: Array }) accessor disabledSigningProviders: string[] = []

    static styles = [
        WgWalletForm.styles,
        css`
            .spinner {
                left: 1em;
                transform: translateY(-50%);
            }
        `,
    ]

    protected onSubmit = (event: SubmitEvent) => {
        event.preventDefault()

        if (
            this.isLoading ||
            !this.selectedPublicKey ||
            !this.selectedSigningProvider
        ) {
            return
        }

        this.dispatchEvent(
            new WalletEditEvent(
                this.partyId,
                this.selectedSigningProvider,
                this.selectedPublicKey
            )
        )
    }

    private onSigningProviderChange(event: Event) {
        const signingProviderId = (event.target as HTMLSelectElement).value
        this.selectedSigningProvider = signingProviderId
        this.selectedPublicKey = ''
        this.dispatchEvent(new SigningProviderChangeEvent(signingProviderId))
    }

    private onPublicKeyChange(event: Event) {
        const publicKey = (event.target as HTMLSelectElement).value
        this.selectedPublicKey = publicKey
    }

    protected get isLoading(): boolean {
        return this.submitting || this.signingProvidersLoading
    }

    protected get submitDisabled(): boolean {
        return (
            this.hasNoSigningProviders ||
            !this.selectedSigningProvider.length ||
            this.selectedSigningProviderDisabled ||
            this.publicKeysLoading
        )
    }

    private get selectedSigningProviderDisabled(): boolean {
        return this.disabledSigningProviders.includes(
            this.selectedSigningProvider
        )
    }

    protected get formFields() {
        // A disabled signing provider shows the placeholder, not its key
        const publicKey = this.selectedSigningProviderDisabled
            ? ''
            : this.selectedPublicKey
        return html`
            <div class="field-group d-flex flex-column">
                <label for="party-id" class="form-label field-label mb-0">
                    Party ID <span class="required">*</span>
                </label>
                <input
                    ?disabled=${true}
                    .value=${this.partyId}
                    class="form-control field-control"
                    id="party-id"
                    type="text"
                    required
                    readonly
                />
            </div>

            <div class="field-group d-flex flex-column">
                <label
                    for="signing-provider-id"
                    class="form-label field-label mb-0"
                >
                    Signing provider <span class="required">*</span>
                </label>
                <div class="select-wrap">
                    <select
                        .value=${this.selectedSigningProvider}
                        ?disabled=${
                            this.submitting ||
                            this.signingProvidersLoading ||
                            this.hasNoSigningProviders
                        }
                        class="form-select field-control"
                        id="signing-provider-id"
                        aria-describedby="signing-provider-help"
                        required
                        @change=${this.onSigningProviderChange}
                    >
                        <option
                            disabled
                            .selected=${!this.selectedSigningProvider}
                            value=""
                        >
                            ${
                                this.signingProvidersLoading
                                    ? this.signingProvidersLoadingLabel
                                    : this.hasNoSigningProviders
                                      ? this.noSigningProvidersLabel
                                      : 'Select signing provider'
                            }
                        </option>
                        ${this.signingProviders.map(
                            (provider) =>
                                html`<option
                                    value=${provider.id}
                                    .selected=${
                                        this.selectedSigningProvider ===
                                        provider.id
                                    }
                                    ?disabled=${this.disabledSigningProviders.includes(provider.id)}
                                >
                                    ${signingProviderLabel(
                                        provider.id,
                                        this.walletType,
                                        this.signingProviders
                                    )}
                                </option>`
                        )}
                    </select>
                    <span class="select-chevron">${chevronDownIcon}</span>
                </div>
                <p id="signing-provider-help" class="form-text mt-0 mb-0">
                    ${signingProviderHint(
                        this.selectedSigningProvider,
                        this.walletType
                    )}
                </p>
            </div>

            <div class="field-group d-flex flex-column">
                <label for="public-key-id" class="form-label field-label mb-0">
                    Public key <span class="required">*</span>
                </label>
                <div class="select-wrap">
                    <select
                        .value=${publicKey}
                        @change=${this.onPublicKeyChange}
                        ?disabled=${this.submitting}
                        class="form-select field-control"
                        id="public-key-id"
                        required
                    >
                        <option disabled .selected=${!publicKey} value="">
                            ${this.publicKeysLoading ? nothing : this.selectedSigningProviderDisabled ? 'Select different signing provider' : 'Select public key'}
                        </option>
                        ${this.publicKeys.map(
                            (key) =>
                                html`<option
                                    value=${key.publicKey}
                                    .selected=${publicKey === key.publicKey}
                                >
                                    ${key.name} (${key.publicKey})
                                </option>`
                        )}
                    </select>
                    ${
                        this.publicKeysLoading
                            ? html`<div
                                  class="spinner d-inline position-absolute top-50"
                              >
                                  <span
                                      class="spinner-border spinner-border-sm"
                                      aria-hidden="true"
                                  ></span>
                              </div>`
                            : nothing
                    }
                    <span class="select-chevron">${chevronDownIcon}</span>
                </div>
            </div>
        `
    }
}
