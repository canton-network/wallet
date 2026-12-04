// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { html, nothing } from 'lit'
import { customElement, property } from 'lit/decorators.js'

import { BaseElement } from '../internal/base-element.ts'
import type { ScopesDiff } from '../logic/scopes.ts'
import './scope-list.ts'

/** Lists how the scopes of an issued access token differ from the requested ones. Renders nothing without differences */
export
@customElement('wg-scope-diff')
class WgScopeDiff extends BaseElement {
    @property({ attribute: false }) accessor diff: ScopesDiff = {
        missing: [],
        extraRecognized: [],
        extraUnrecognized: [],
    }

    static styles = [BaseElement.styles]

    private renderSection(
        variant: string,
        description: string,
        scopes: string[]
    ) {
        if (!scopes.length) {
            return nothing
        }
        return html`<div class="alert alert-${variant} mb-2">
            <p class="mb-2">${description}</p>
            <wg-scope-list .scopes=${scopes}></wg-scope-list>
        </div>`
    }

    protected render() {
        const { missing, extraRecognized, extraUnrecognized } = this.diff
        return html`${this.renderSection(
            'danger',
            'Not requested, but granted. These give the dApp more access than it requested:',
            extraRecognized
        )}
        ${this.renderSection(
            'warning',
            'Requested, but not granted. The dApp may not work as expected without them:',
            missing
        )}
        ${this.renderSection(
            'secondary',
            'Added by the identity provider, and not recognized by Wallet Gateway:',
            extraUnrecognized
        )}`
    }
}
