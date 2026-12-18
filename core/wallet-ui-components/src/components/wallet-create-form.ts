// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type {
    KeyName,
    PartyHint,
    SigningAlgorithm,
    SigningProviderId,
} from '@canton-network/core-wallet-user-rpc-client'
import { html, nothing } from 'lit'
import { customElement, property, state } from 'lit/decorators.js'

import { chevronDownIcon } from '../icons/index.ts'
import {
    signingAlgorithmLabel,
    signingProviderHint,
    signingProviderLabel,
} from '../signing-providers.ts'
import { SigningProviderChangeEvent, WgWalletForm } from './wallet-form.ts'
export { SigningProviderChangeEvent } from './wallet-form.ts'

export class WalletCreateEvent extends Event {
    constructor(
        public partyHint: PartyHint,
        public signingProviderId: SigningProviderId,
        public primary: boolean,
        public keyName?: KeyName | undefined,
        /** Set when the signing provider offers a choice of algorithms */
        public signingAlgorithm?: SigningAlgorithm | undefined
    ) {
        super('wallet-create', { bubbles: true, composed: true })
    }
}

export
@customElement('wg-wallet-create-form')
class WgWalletCreateForm extends WgWalletForm {
    protected readonly submitLabel = 'Add'
    protected readonly submittingLabel = 'Adding...'
    protected readonly submittingMessage = 'Creating party, please wait...'
    protected get submitDisabled(): boolean {
        return this.hasNoSigningProviders
    }

    @property({ type: Array }) accessor keySigningProviders: string[] = []
    @property({ type: Boolean }) accessor showPrimary = true

    @state() accessor partyHint = ''
    @property() accessor selectedSigningProvider = ''
    @state() accessor isPrimaryValue = false
    @state() accessor publicKeyValue = ''
    /** The chosen algorithm, empty until one is chosen: then the first one applies */
    @state() accessor signingAlgorithmValue: SigningAlgorithm | '' = ''

    protected onSubmit = (event: SubmitEvent) => {
        event.preventDefault()

        if (this.isLoading || this.hasNoSigningProviders) {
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
                keyName,
                this.selectedSigningAlgorithm
            )
        )
    }

    /** The signing algorithms the selected provider can create keys of */
    private get signingAlgorithms(): ReadonlyArray<SigningAlgorithm> {
        return (
            this.signingProviders.find(
                (provider) => provider.id === this.selectedSigningProvider
            )?.signingAlgorithms ?? []
        )
    }

    private get selectedSigningAlgorithm(): SigningAlgorithm | undefined {
        const algorithms = this.signingAlgorithms
        return this.signingAlgorithmValue &&
            algorithms.includes(this.signingAlgorithmValue)
            ? this.signingAlgorithmValue
            : algorithms[0]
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
        this.signingAlgorithmValue = ''
        this.dispatchEvent(new SigningProviderChangeEvent(signingProviderId))
    }

    protected get isLoading(): boolean {
        return (
            this.submitting ||
            this.signingProvidersLoading ||
            (this.showPublicKeySelect && this.publicKeysLoading)
        )
    }

    private onPartyHintInput = (event: InputEvent) => {
        this.partyHint = (event.target as HTMLInputElement).value
    }

    private onPublicKeyChange = (event: Event) => {
        this.publicKeyValue = (event.target as HTMLSelectElement).value
    }

    private onSigningAlgorithmChange = (event: Event) => {
        this.signingAlgorithmValue = (event.target as HTMLSelectElement)
            .value as SigningAlgorithm
    }

    private onPrimaryChange = (event: Event) => {
        this.isPrimaryValue = (event.target as HTMLInputElement).checked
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

            ${
                this.signingAlgorithms.length > 0
                    ? html`
                          <div class="field-group d-flex flex-column">
                              <label
                                  for="signing-algorithm"
                                  class="form-label field-label mb-0"
                              >
                                  Signing algorithm
                                  <span class="required">*</span>
                              </label>
                              <div class="select-wrap">
                                  <select
                                      .value=${this.selectedSigningAlgorithm ?? ''}
                                      @change=${this.onSigningAlgorithmChange}
                                      ?disabled=${this.submitting}
                                      class="form-select field-control"
                                      id="signing-algorithm"
                                      required
                                  >
                                      ${this.signingAlgorithms.map(
                                          (algorithm) =>
                                              html`<option
                                                  value=${algorithm}
                                                  .selected=${
                                                      this.selectedSigningAlgorithm ===
                                                      algorithm
                                                  }
                                              >
                                                  ${signingAlgorithmLabel(
                                                      algorithm
                                                  )}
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
