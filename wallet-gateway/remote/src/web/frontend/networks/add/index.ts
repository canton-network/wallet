// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    BaseElement,
    type NetworkEditSaveEvent,
    handleErrorToast,
    toRelHref,
} from '@canton-network/core-wallet-ui-components'
import type { Idp } from '@canton-network/core-wallet-user-rpc-client'
import { css, html } from 'lit'
import { customElement, state } from 'lit/decorators.js'

import { detectCurrentOrigin } from '../../listeners.ts'
import { setLocationHref } from '../../navigation.ts'
import { NETWORK_FORM_DOCS_URLS, PAGE_HELP } from '../../page-help.ts'
import { createUserClient } from '../../rpc-client.ts'
import '../../index.ts'
import { stateManager } from '../../state-manager.ts'
import { changedListHref } from '../../utils.ts'

@customElement('user-ui-add-network')
export class UserUiAddNetwork extends BaseElement {
    @state() accessor loading = false
    @state() private accessor idps: Idp[] = []

    static styles = [
        BaseElement.styles,
        css`
            :host {
                display: block;
                max-width: 900px;
                margin: 0 auto;
            }

            .form-wrap {
                width: 100%;
            }
        `,
    ]

    async connectedCallback(): Promise<void> {
        super.connectedCallback()
        await this.loadIdps()
    }

    private async loadIdps() {
        try {
            const currentOrigin = await detectCurrentOrigin()
            const userClient = await createUserClient(
                await stateManager.accessToken.get(currentOrigin)
            )
            const result = await userClient.request({ method: 'listIdps' })
            this.idps = result.idps
        } catch (error) {
            handleErrorToast(error)
        }
    }

    private navigateBack() {
        setLocationHref(toRelHref('/networks'))
    }

    private async onSave(e: NetworkEditSaveEvent) {
        this.loading = true

        const { auth, adminAuth, serviceAccountAuth } = e.network

        try {
            const currentOrigin = await detectCurrentOrigin()
            const userClient = await createUserClient(
                await stateManager.accessToken.get(currentOrigin)
            )
            await userClient.request({
                method: 'addNetwork',
                params: {
                    network: {
                        id: e.network.id,
                        name: e.network.name,
                        description: e.network.description,
                        identityProviderId: e.network.identityProviderId,
                        ...(e.network.synchronizerId && {
                            synchronizerId: e.network.synchronizerId as string,
                        }),
                        ledgerApi: e.network.ledgerApi,
                        auth,
                        ...(adminAuth && { adminAuth }),
                        ...(serviceAccountAuth && { serviceAccountAuth }),
                    },
                },
            })

            setLocationHref(changedListHref('/networks/', 'added'))
        } catch (error) {
            this.loading = false
            handleErrorToast(error)
        }
    }

    protected render() {
        return html`
            <wg-page-header heading="Add network" .help=${PAGE_HELP.networks}>
                <wg-back-link @click=${this.navigateBack}></wg-back-link>
            </wg-page-header>

            <div class="form-wrap">
                <network-form
                    mode="add"
                    .idps=${this.idps}
                    .docsUrls=${NETWORK_FORM_DOCS_URLS}
                    @network-edit-save=${this.onSave}
                ></network-form>
            </div>
        `
    }
}
