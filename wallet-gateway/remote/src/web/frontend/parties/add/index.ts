// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { SigningProvider } from '@canton-network/core-signing-lib'
import {
    type SigningProviderChangeEvent,
    type SigningProviderConnectEvent,
    type WalletCreateEvent,
    handleErrorToast,
    toRelPath,
} from '@canton-network/core-wallet-ui-components'
import {
    buildCreateWalletParams,
    PARTY_STATUS_PARAM,
    walletStatusToCode,
} from '@canton-network/core-wallet-ui-components/logic'
import type {
    SigningProviderId,
    SigningProviderStatus,
} from '@canton-network/core-wallet-user-rpc-client'
import { html } from 'lit'
import { customElement, state } from 'lit/decorators.js'

import { detectCurrentOrigin } from '../../listeners.ts'
import { setLocationHref } from '../../navigation.ts'
import { PAGE_HELP } from '../../page-help.ts'
import '../../index.ts'
import { createUserClient } from '../../rpc-client.ts'
import { stateManager } from '../../state-manager.ts'
import { showToast } from '../../utils.ts'
import { UserUiAddOrEditParty } from '../common.ts'

@customElement('user-ui-add-party')
export class UserUiAddParty extends UserUiAddOrEditParty {
    protected pageTitle = 'Create a new party'
    protected readonly help = PAGE_HELP.createParty
    protected get showToast() {
        return this.selectedSigningProvider === SigningProvider.FIREBLOCKS
    }

    @state() private accessor signingProviderStatus:
        | SigningProviderStatus
        | undefined
    @state() private accessor signingProviderStatusLoading = false

    protected override async onSigningProviderChange(
        event: SigningProviderChangeEvent
    ) {
        this.signingProviderStatus = undefined
        this.signingProviderStatusLoading = false
        await super.onSigningProviderChange(event)
    }

    /** Lists the keys only once the user's account is linked */
    protected override async getSigningProviderKeys(
        signingProviderId: SigningProviderId
    ) {
        await this.updateStatus(signingProviderId)
    }

    private async onConnectSigningProvider({
        signingProviderId,
        code,
    }: SigningProviderConnectEvent) {
        const status = await this.updateStatus(signingProviderId, code)
        if (status?.status === 'not-linked') {
            showToast(
                'Not connected yet',
                "Connect your account on the signing provider's page first.",
                'info'
            )
        } else if (status?.message) {
            showToast('Connected', status.message, 'success')
        }
    }

    private async requestStatus(
        signingProviderId: SigningProviderId,
        code?: string
    ): Promise<SigningProviderStatus> {
        const currentOrigin = await detectCurrentOrigin()
        const userClient = await createUserClient(
            await stateManager.accessToken.get(currentOrigin)
        )
        return code
            ? userClient.request({
                  method: 'connectSigningProvider',
                  params: { signingProviderId, code },
              })
            : userClient.request({
                  method: 'getSigningProviderStatus',
                  params: { signingProviderId },
              })
    }

    private async updateStatus(
        signingProviderId: SigningProviderId,
        code?: string
    ): Promise<SigningProviderStatus | undefined> {
        this.signingProviderStatusLoading = true
        let status: SigningProviderStatus | undefined
        try {
            status = await this.requestStatus(signingProviderId, code)
        } catch (error) {
            handleErrorToast(error)
        }

        // The user may have selected another provider meanwhile
        if (this.selectedSigningProvider !== signingProviderId) return undefined
        this.signingProviderStatusLoading = false
        if (!status) return undefined
        this.signingProviderStatus = status
        if (status.status === 'linked') {
            await super.getSigningProviderKeys(signingProviderId)
        }
        return status
    }

    private async onCreateParty(event: WalletCreateEvent) {
        this.submitting = true

        try {
            const currentOrigin = await detectCurrentOrigin()
            const userClient = await createUserClient(
                await stateManager.accessToken.get(currentOrigin)
            )
            const result = await userClient.request({
                method: 'createWallet',
                params: buildCreateWalletParams(event),
            })

            setLocationHref(
                `${toRelPath('/parties/')}?${PARTY_STATUS_PARAM}=${walletStatusToCode(result.wallet.status)}`
            )
        } catch (error) {
            // The status may be unknown or have changed since the form asked for it
            const status = await this.requestStatus(
                event.signingProviderId
            ).catch(() => undefined)
            // Only an error that sends the user to the link page is replaced by the step
            if (
                status?.status === 'not-linked' &&
                error instanceof Error &&
                error.message.includes(status.linkUrl)
            ) {
                this.signingProviderStatus = status
            } else {
                handleErrorToast(error)
            }
            this.submitting = false
        }
    }

    protected get form() {
        return html`
            <wg-wallet-create-form
                .signingProviders=${this.signingProviders}
                ?signingProvidersLoading=${this.signingProvidersLoading}
                .keySigningProviders=${[SigningProvider.FIREBLOCKS]}
                .selectedSigningProvider=${this.selectedSigningProvider}
                .publicKeys=${this.publicKeys}
                .submitLabel=${'Create party'}
                ?submitting=${this.submitting}
                ?publicKeysLoading=${this.publicKeysLoading}
                .signingProviderStatus=${this.signingProviderStatus}
                ?signingProviderStatusLoading=${this.signingProviderStatusLoading}
                @wallet-create=${this.onCreateParty}
                @signing-provider-change=${this.onSigningProviderChange}
                @signing-provider-connect=${this.onConnectSigningProvider}
            ></wg-wallet-create-form>
        `
    }
}
