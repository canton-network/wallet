// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { html, nothing } from 'lit'
import { customElement, property } from 'lit/decorators.js'

import { BaseElement } from '../internal/base-element.ts'
import { assessScopes } from '../logic/scopes.ts'
import './scope-list.ts'

/** Read-only summary of the scopes a dApp requested, compared with the scopes recognized by Canton. Renders nothing without requested scopes */
export
@customElement('wg-requested-scopes')
class WgRequestedScopes extends BaseElement {
    /** Requested scopes */
    @property({ type: Array }) accessor scopes: string[] | undefined = undefined
    @property({ type: String }) accessor origin = ''

    static styles = [BaseElement.styles]

    protected render() {
        const origin = html`<strong class="text-break"
            >${this.origin || 'This dApp'}</strong
        >`
        const assessment = assessScopes(this.scopes)

        switch (assessment.verdict) {
            case 'none':
                return nothing
            case 'scoped':
                return html`<div class="alert alert-info mb-0">
                    <p class="mb-2">
                        ${origin} requests these ledger access scopes:
                    </p>
                    <wg-scope-list
                        .scopes=${assessment.recognized}
                    ></wg-scope-list>
                    <p class="mt-2 mb-0 small">
                        Scopes limit what the dApp can do on the ledger on your
                        behalf.
                    </p>
                </div>`
            case 'partial':
                return html`<div class="alert alert-info mb-2">
                        <p class="mb-2">
                            ${origin} requests these ledger access scopes:
                        </p>
                        <wg-scope-list
                            .scopes=${assessment.recognized}
                        ></wg-scope-list>
                    </div>
                    <div class="alert alert-warning mb-0">
                        <p class="mb-2">
                            Wallet Gateway doesn't recognize these scopes. They
                            may have no effect, or an effect it can't describe:
                        </p>
                        <wg-scope-list
                            .scopes=${assessment.unrecognized}
                        ></wg-scope-list>
                    </div>`
            case 'unrecognized':
                return html`<div class="alert alert-danger mb-0">
                    <p class="mb-2">
                        ${origin} requests ledger access scopes Wallet Gateway
                        doesn't recognize:
                    </p>
                    <wg-scope-list
                        .scopes=${assessment.unrecognized}
                    ></wg-scope-list>
                    <p class="mt-2 mb-0">
                        If the ledger doesn't recognize them either, the dApp
                        gets full ledger access.
                    </p>
                </div>`
        }
    }
}
