// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { WalletType } from '@canton-network/core-types'
import type { Wallet } from '@canton-network/core-wallet-user-rpc-client'
import { css, html } from 'lit'
import { customElement, property } from 'lit/decorators.js'

import { BaseElement } from '../internal/base-element.ts'
import { isWalletEditable, partitionWallets } from '../logic/parties.ts'
import type { SigningProviderOption } from '../signing-providers.ts'
import './wallet-card.ts'

/**
 * The grid of party cards: wallets that still need to be allocated first, then
 * the allocated ones. The cards' `wallet-allocate`, `wallet-edit` and
 * `wallet-set-primary` events bubble out of this element.
 */
export
@customElement('wg-wallet-list')
class WgWalletList extends BaseElement {
    /** The wallets to show. While it is undefined, a loading text is shown */
    @property({ type: Array }) accessor wallets: Wallet[] | undefined =
        undefined
    /** Disables the cards' actions, e.g. while a request is in flight */
    @property({ type: Boolean }) accessor loading = false
    /** Wallets of this signing provider can't be edited */
    @property() accessor nonEditableSigningProviderId = ''
    /** Where the wallets run, passed on to the cards */
    @property() accessor walletType: WalletType = WalletType.Remote
    /** The signing providers, passed on to the cards to show their names */
    @property({ type: Array })
    accessor signingProviders: SigningProviderOption[] = []

    static styles = [
        BaseElement.styles,
        css`
            :host {
                display: block;
            }
        `,
    ]

    render() {
        const { verifiedWallets, unverifiedWallets } = partitionWallets(
            this.wallets
        )

        return html`
            ${
                this.wallets === undefined
                    ? html`<p class="text-body-secondary mb-3">
                          Loading parties...
                      </p>`
                    : ''
            }
            ${
                unverifiedWallets.length
                    ? html`<div class="row g-3">
                          ${unverifiedWallets.map(
                              (wallet) => html`
                                  <div class="col-md-6 col-lg-4">
                                      <wg-wallet-card
                                          .wallet=${wallet}
                                          .walletType=${this.walletType}
                                          .signingProviders=${this.signingProviders}
                                          ?loading=${this.loading}
                                      ></wg-wallet-card>
                                  </div>
                              `
                          )}
                      </div>`
                    : ''
            }

            <div class="row g-3 ${unverifiedWallets.length ? 'mt-0' : ''}">
                ${verifiedWallets.map(
                    (wallet) => html`
                        <div class="col-md-6 col-lg-4">
                            <wg-wallet-card
                                .wallet=${wallet}
                                .walletType=${this.walletType}
                                .signingProviders=${this.signingProviders}
                                verified
                                .editable=${isWalletEditable(
                                    wallet,
                                    this.nonEditableSigningProviderId
                                )}
                                ?loading=${this.loading}
                            ></wg-wallet-card>
                        </div>
                    `
                )}
            </div>
        `
    }
}
