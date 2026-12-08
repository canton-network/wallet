// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    BaseElement,
    type IdpFormSaveEvent,
    type IdpFormDeleteEvent,
    handleErrorToast,
    toRelHref,
} from '@canton-network/core-wallet-ui-components'
import type { Idp, Network } from '@canton-network/core-wallet-user-rpc-client'
import { css, html, nothing } from 'lit'
import { customElement, state } from 'lit/decorators.js'

import { detectCurrentOrigin } from '../../listeners.ts'
import { setLocationHref } from '../../navigation.ts'
import { PAGE_HELP } from '../../page-help.ts'
import { createUserClient } from '../../rpc-client.ts'
import '../../index.ts'
import { stateManager } from '../../state-manager.ts'
import { changedListHref } from '../../utils.ts'

/** Whether the network logs in, or gets a client_credentials token, through `idpId` */
const usesIdp = (network: Network, idpId: string) =>
    network.identityProviderId === idpId ||
    [network.auth, network.adminAuth, network.serviceAccountAuth].some(
        (auth) =>
            auth?.method === 'client_credentials' &&
            auth.identityProviderId === idpId
    )

@customElement('user-ui-review-idp')
export class UserUiReviewIdp extends BaseElement {
    @state() accessor idp: Idp | null = null
    @state() accessor loading = true
    @state() private accessor usedByNetworks: string[] = []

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
        await this.loadIdp()
    }

    private async loadIdp() {
        const params = new URLSearchParams(window.location.search)
        const idpId = params.get('id')

        if (!idpId) {
            this.navigateBack()
            return
        }

        try {
            const currentOrigin = await detectCurrentOrigin()
            const userClient = await createUserClient(
                await stateManager.accessToken.get(currentOrigin)
            )
            const [result, networksResult] = await Promise.all([
                userClient.request({ method: 'listIdps' }),
                userClient.request({ method: 'listNetworks' }),
            ])

            const found = result.idps.find((i: Idp) => i.id === idpId)
            if (!found) {
                handleErrorToast(
                    new Error(`Identity provider "${idpId}" not found`)
                )
                this.navigateBack()
                return
            }

            this.idp = found
            // listNetworks leaves out the auth, which can override the IdP
            const networks = await Promise.all(
                networksResult.networks.map(async ({ id }) => {
                    const { network } = await userClient.request({
                        method: 'getNetwork',
                        params: { networkId: id },
                    })
                    return network
                })
            )
            this.usedByNetworks = networks
                .filter((network) => usesIdp(network, idpId))
                .map((network) => network.name)
        } catch (error) {
            handleErrorToast(error)
            this.navigateBack()
        } finally {
            this.loading = false
        }
    }

    private navigateBack() {
        setLocationHref(toRelHref('/identity-providers'))
    }

    private async onSave(e: IdpFormSaveEvent) {
        try {
            const currentOrigin = await detectCurrentOrigin()
            const userClient = await createUserClient(
                await stateManager.accessToken.get(currentOrigin)
            )
            await userClient.request({
                method: 'addIdp',
                params: { idp: e.idp },
            })

            setLocationHref(changedListHref('/identity-providers/', 'saved'))
        } catch (error) {
            handleErrorToast(error)
        }
    }

    private async onDelete(e: IdpFormDeleteEvent) {
        if (!confirm(`Delete identity provider "${e.idp.id}"?`)) return

        try {
            const currentOrigin = await detectCurrentOrigin()
            const userClient = await createUserClient(
                await stateManager.accessToken.get(currentOrigin)
            )
            await userClient.request({
                method: 'removeIdp',
                params: { identityProviderId: e.idp.id },
            })

            setLocationHref(changedListHref('/identity-providers/', 'deleted'))
        } catch (error) {
            handleErrorToast(error)
        }
    }

    private onCancel() {
        this.navigateBack()
    }

    protected render() {
        if (this.loading) {
            return html`<p class="mb-0 text-body-secondary">
                Loading identity provider...
            </p>`
        }

        if (!this.idp) {
            return nothing
        }

        return html`
            <wg-page-header
                heading="Edit identity provider"
                .help=${PAGE_HELP.identityProviders}
            >
                <wg-back-link @click=${this.navigateBack}></wg-back-link>
            </wg-page-header>

            <div class="form-wrap">
                <idp-form
                    mode="review"
                    .idp=${this.idp}
                    .usedByNetworks=${this.usedByNetworks}
                    @idp-form-save=${this.onSave}
                    @idp-form-cancel=${this.onCancel}
                    @idp-form-delete=${this.onDelete}
                ></idp-form>
            </div>
        `
    }
}
