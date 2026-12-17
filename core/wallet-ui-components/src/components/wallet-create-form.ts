// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type {
    KeyName,
    PartyHint,
    SigningProviderId,
    SigningProviderStatus,
} from '@canton-network/core-wallet-user-rpc-client'
import { html, nothing } from 'lit'
import { customElement, property, state } from 'lit/decorators.js'

import { chevronDownIcon } from '../icons/index.ts'
import {
    signingProviderHint,
    signingProviderLabel,
} from '../signing-providers.ts'
import './copy-button.ts'
import { SigningProviderChangeEvent, WgWalletForm } from './wallet-form.ts'
export { SigningProviderChangeEvent } from './wallet-form.ts'

export class WalletCreateEvent extends Event {
    constructor(
        public partyHint: PartyHint,
        public signingProviderId: SigningProviderId,
        public primary: boolean,
        public keyName?: KeyName | undefined
    ) {
        super('wallet-create', { bubbles: true, composed: true })
    }
}

/** The code is unset when the user connects on the signing provider's page alone */
export class SigningProviderConnectEvent extends Event {
    constructor(
        public signingProviderId: SigningProviderId,
        public code?: string | undefined
    ) {
        super('signing-provider-connect', { bubbles: true, composed: true })
    }
}

export
@customElement('wg-wallet-create-form')
class WgWalletCreateForm extends WgWalletForm {
    protected readonly submitLabel = 'Add'
    protected readonly submittingLabel = 'Adding...'
    protected readonly submittingMessage = 'Creating party, please wait...'
    protected get submitDisabled(): boolean {
        return (
            this.hasNoSigningProviders ||
            this.signingProviderStatus?.status === 'not-linked'
        )
    }

    @property({ type: Array }) accessor keySigningProviders: string[] = []
    @property({ type: Boolean }) accessor showPrimary = true
    /** Whether the user has to connect the selected signing provider first */
    @property({ type: Object }) accessor signingProviderStatus:
        | SigningProviderStatus
        | undefined
    @property({ type: Boolean }) accessor signingProviderStatusLoading = false

    @state() accessor partyHint = ''
    @property() accessor selectedSigningProvider = ''
    @state() accessor isPrimaryValue = false
    @state() accessor publicKeyValue = ''
    @state() accessor codeValue = ''

    protected onSubmit = (event: SubmitEvent) => {
        event.preventDefault()

        if (this.isLoading || this.submitDisabled) {
            return
        }

        const selectedKey = this.publicKeys.find(
            (key) => key.id === this.publicKeyValue
        )
        const keyName = selectedKey?.name

        this.dispatchEvent(
            new WalletCreateEvent(
                this.partyHint,
                this.selectedSigningProvider,
                this.isPrimaryValue,
                keyName
            )
        )
    }

    private get showPublicKeySelect(): boolean {
        return (
            !!this.selectedSigningProvider &&
            this.keySigningProviders.includes(this.selectedSigningProvider)
        )
    }

    private onSigningProviderChange(event: Event) {
        const signingProviderId = (event.target as HTMLSelectElement).value
        this.selectedSigningProvider = signingProviderId
        this.publicKeyValue = ''
        this.codeValue = ''
        this.dispatchEvent(new SigningProviderChangeEvent(signingProviderId))
    }

    protected get isLoading(): boolean {
        return (
            this.submitting ||
            this.signingProvidersLoading ||
            this.signingProviderStatusLoading ||
            (this.showPublicKeySelect && this.publicKeysLoading)
        )
    }

    private onPartyHintInput = (event: InputEvent) => {
        this.partyHint = (event.target as HTMLInputElement).value
    }

    private onPublicKeyChange = (event: Event) => {
        this.publicKeyValue = (event.target as HTMLSelectElement).value
    }

    private onPrimaryChange = (event: Event) => {
        this.isPrimaryValue = (event.target as HTMLInputElement).checked
    }

    private onCodeInput = (event: InputEvent) => {
        this.codeValue = (event.target as HTMLInputElement).value
    }

    private onCodeKeydown = (event: KeyboardEvent) => {
        if (event.key === 'Enter') this.onConnect()
    }

    private onConnect() {
        this.dispatchEvent(
            new SigningProviderConnectEvent(
                this.selectedSigningProvider,
                this.codeValue.trim() || undefined
            )
        )
    }

    private get connectStep() {
        const status = this.signingProviderStatus
        if (status?.status !== 'not-linked') return nothing

        const { linkUrl, acceptsCode } = status
        const provider = signingProviderLabel(
            this.selectedSigningProvider,
            this.walletType,
            this.signingProviders
        )

        return html`
            <section
                class="d-flex flex-column gap-3 p-3 border rounded"
                aria-labelledby="connect-heading"
            >
                <h2 id="connect-heading" class="h6 mb-0">
                    Connect ${provider}
                </h2>
                <p class="form-text mt-0 mb-0">
                    Open this page to connect your ${provider} account, then
                    ${
                        acceptsCode
                            ? 'enter the code it gives you'
                            : 'check again'
                    }.
                </p>
                <div class="d-flex align-items-center gap-2 text-break">
                    <a href=${linkUrl} target="_blank" rel="noopener noreferrer"
                        >${linkUrl}</a
                    >
                    <wg-copy-button
                        .value=${linkUrl}
                        label="Copy link"
                    ></wg-copy-button>
                </div>
                ${
                    acceptsCode
                        ? html`
                              <div class="field-group d-flex flex-column">
                                  <label
                                      for="connect-code"
                                      class="form-label field-label mb-0"
                                      >Code</label
                                  >
                                  <input
                                      .value=${this.codeValue}
                                      @input=${this.onCodeInput}
                                      @keydown=${this.onCodeKeydown}
                                      ?disabled=${this.isLoading}
                                      class="form-control field-control"
                                      id="connect-code"
                                      type="text"
                                      autocomplete="off"
                                  />
                              </div>
                          `
                        : nothing
                }
                <button
                    class="btn btn-primary btn-sm rounded-pill align-self-start d-inline-flex align-items-center gap-2"
                    type="button"
                    ?disabled=${
                        this.isLoading ||
                        (acceptsCode && !this.codeValue.trim())
                    }
                    @click=${this.onConnect}
                >
                    ${
                        this.signingProviderStatusLoading
                            ? html`<span
                                  class="spinner-border spinner-border-sm"
                                  aria-hidden="true"
                              ></span>`
                            : nothing
                    }
                    ${acceptsCode ? 'Connect' : 'Check again'}
                </button>
            </section>
        `
    }

    protected get formFields() {
        return html`
            <div class="field-group d-flex flex-column">
                <label for="party-id-hint" class="form-label field-label mb-0">
                    Party hint <span class="required">*</span>
                </label>
                <input
                    .value=${this.partyHint}
                    @input=${this.onPartyHintInput}
                    ?disabled=${this.submitting}
                    class="form-control field-control"
                    id="party-id-hint"
                    type="text"
                    placeholder="e.g. alice"
                    aria-describedby="party-id-hint-help"
                    required
                />
                <p id="party-id-hint-help" class="form-text mt-0 mb-0">
                    The start of the party ID, for example alice::1220…
                </p>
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

            ${this.connectStep}
            ${
                this.showPublicKeySelect
                    ? html`
                          <div class="field-group d-flex flex-column">
                              <label
                                  for="vault-name"
                                  class="form-label field-label mb-0"
                              >
                                  Vault name
                                  <span class="required">*</span>
                              </label>
                              <div class="select-wrap">
                                  <select
                                      .value=${this.publicKeyValue}
                                      @change=${this.onPublicKeyChange}
                                      ?disabled=${this.isLoading}
                                      class="form-select field-control"
                                      id="vault-name"
                                      required
                                  >
                                      <option
                                          disabled
                                          .selected=${!this.publicKeyValue}
                                          value=""
                                      >
                                          ${
                                              this.isLoading
                                                  ? 'Loading vaults...'
                                                  : 'Select vault name'
                                          }
                                      </option>
                                      ${this.publicKeys.map(
                                          (key) =>
                                              html`<option
                                                  value=${key.id}
                                                  .selected=${
                                                      this.publicKeyValue ===
                                                      key.id
                                                  }
                                              >
                                                  ${key.name}
                                              </option>`
                                      )}
                                  </select>
                                  <span class="select-chevron"
                                      >${chevronDownIcon}</span
                                  >
                              </div>
                          </div>
                      `
                    : nothing
            }
            ${
                this.showPrimary
                    ? html`
                          <div class="primary-row mb-0">
                              <input
                                  id="primary"
                                  type="checkbox"
                                  .checked=${this.isPrimaryValue}
                                  @change=${this.onPrimaryChange}
                                  class="form-check-input"
                                  ?disabled=${this.submitting}
                              />
                              <label
                                  for="primary"
                                  class="form-check-label primary-label"
                                  >Set as primary wallet</label
                              >
                          </div>
                      `
                    : nothing
            }
        `
    }
}
