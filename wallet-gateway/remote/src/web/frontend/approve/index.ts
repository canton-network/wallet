// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { clearSign } from '@canton-network/core-clear-signing'
import {
    SigningPayloadKind,
    type ClearSigningErrorCode,
    type ClearSigningResult,
    type HashingSchemeVersion,
} from '@canton-network/core-clear-signing-lib'
import { computePreparedTransactionHash } from '@canton-network/core-tx-hashing'
import {
    type ParsedTransactionInfo,
    parsePreparedTransaction,
} from '@canton-network/core-tx-visualizer'
import { PartyLevelRight } from '@canton-network/core-wallet-store'
import {
    BaseElement,
    handleErrorToast,
    toRelHref,
} from '@canton-network/core-wallet-ui-components'
import type {
    SignResult,
    GetTransactionStatusResult,
} from '@canton-network/core-wallet-user-rpc-client'
import { html } from 'lit'
import { customElement, state } from 'lit/decorators.js'

import { ACTIVITIES_PAGE_REDIRECT } from '../constants.ts'
import { listDescriptors } from '../descriptors-store.ts'
import { detectCurrentOrigin } from '../listeners.ts'
import '../index.ts'
import { setLocationHref } from '../navigation.ts'
import { PAGE_HELP } from '../page-help.ts'
import { createUserClient } from '../rpc-client.ts'
import { stateManager } from '../state-manager.ts'
import { showToast } from '../utils.ts'

const POLL_INTERVAL_MS = 3000

@customElement('user-ui-approve')
export class ApproveUi extends BaseElement {
    @state() accessor isApproving = false
    @state() accessor isDeleting = false
    @state() accessor disabled = false
    @state() accessor transactionId = ''
    @state() accessor commandId = ''
    @state() accessor partyId = ''
    @state() accessor txHash = ''
    /**
     * The hash computed here from the transaction on screen, sent with the approval. The gateway signs
     * only if it equals the hash of the transaction it holds. Null until computed, or on a mismatch.
     */
    @state() accessor reviewedHash: string | null = null
    @state() accessor hashMismatch = false
    @state() accessor tx = ''
    @state() accessor txParsed: ParsedTransactionInfo | null = null
    @state() accessor clearSigning: ClearSigningResult | null = null
    @state() accessor clearSigningError: string | null = null
    @state() accessor previewNotice: string | null = null
    @state() accessor status = ''
    @state() accessor createdAt: string | null = null
    @state() accessor signedAt: string | null = null
    @state() accessor origin: string | null = null
    @state() accessor canSubmit = true
    @state() accessor walletCapabilityMessage: string | null = null

    @state() accessor externalTxId: string | null = null
    @state() accessor failureReason: string | null = null
    @state() accessor isSigning = false
    private pollTimer: ReturnType<typeof setTimeout> | null = null
    private pollDelay = POLL_INTERVAL_MS
    private polling = false

    connectedCallback(): void {
        super.connectedCallback()
        // A transaction to preview travels in the fragment, which never reaches the server.
        const preview = new URLSearchParams(window.location.hash.slice(1))
        const previewTx = preview.get('preview')
        if (previewTx) {
            void this.showPreview(previewTx)
            return
        }
        const url = new URL(window.location.href)
        this.transactionId = url.searchParams.get('transactionId') || ''
        this.pollDelay = POLL_INTERVAL_MS
        document.addEventListener('visibilitychange', this.onVisibilityChange)
        void this.updateState()
    }

    disconnectedCallback(): void {
        super.disconnectedCallback()
        this.polling = false
        this.stopPolling()
        document.removeEventListener(
            'visibilitychange',
            this.onVisibilityChange
        )
    }

    private closeOrGoToList() {
        // Disable action buttons while leaving the page
        this.disabled = true
        const params = new URLSearchParams(window.location.search)
        // if approve view was triggered via dApp, close it after action
        // otherwise go back to activity list
        const shouldClose = params.has('closeafteraction')
        setTimeout(() => {
            if (shouldClose && window.opener) {
                window.close()
            } else {
                setLocationHref(toRelHref(ACTIVITIES_PAGE_REDIRECT))
            }
        }, 2000)
    }

    private async updateState() {
        const currentOrigin = await detectCurrentOrigin()
        const userClient = await createUserClient(
            await stateManager.accessToken.get(currentOrigin)
        )

        const result = await userClient.request({
            method: 'getTransaction',
            params: { transactionId: this.transactionId },
        })
        this.transactionId = result.id
        this.commandId = result.commandId
        this.txHash = result.preparedTransactionHash
        this.tx = result.preparedTransaction
        this.status = result.status
        this.createdAt = result.createdAt || null
        this.signedAt = result.signedAt || null
        this.origin = result.origin || null
        this.externalTxId = result.externalTxId || null
        this.failureReason = result.failureReason || null
        await this.describeTransaction(result.preparedTransactionHash)
        // Describing hashes the transaction, so the page may have been removed meanwhile.
        if (!this.isConnected) return

        const wallets = await userClient.request({
            method: 'listWallets',
            params: {},
        })
        const primaryWallet = wallets.find((w) => w.primary)
        this.partyId = primaryWallet?.partyId || ''
        const rights = primaryWallet?.rights
        const submitCapable = !!(
            rights?.includes(PartyLevelRight.CanActAs) ||
            rights?.includes(PartyLevelRight.CanExecuteAs)
        )
        this.canSubmit = submitCapable
        this.walletCapabilityMessage = submitCapable
            ? null
            : 'The selected wallet is read-only for submission (no CanActAs/CanExecuteAs right).'

        this.syncPolling()
    }

    private onVisibilityChange = () => {
        if (document.hidden) {
            this.stopPolling()
        } else {
            this.pollDelay = POLL_INTERVAL_MS
            this.syncPolling()
        }
    }

    private syncPolling() {
        if (
            this.isConnected &&
            this.status === 'awaiting-signature' &&
            !document.hidden
        ) {
            this.startPolling()
        } else {
            this.stopPolling()
        }
    }

    private startPolling() {
        if (this.pollTimer) return
        this.pollTimer = setTimeout(() => void this.poll(), this.pollDelay)
    }

    private stopPolling() {
        if (this.pollTimer) {
            clearTimeout(this.pollTimer)
            this.pollTimer = null
        }
    }

    private async poll() {
        this.pollTimer = null
        if (this.polling) return
        this.polling = true

        try {
            const currentOrigin = await detectCurrentOrigin()
            const userClient = await createUserClient(
                await stateManager.accessToken.get(currentOrigin)
            )
            const res: GetTransactionStatusResult = await userClient.request({
                method: 'getTransactionStatus',
                params: {
                    transactionId: this.transactionId,
                    partyId: this.partyId,
                },
            })

            if (!this.isConnected) return
            if (res.status !== this.status) {
                this.pollDelay = POLL_INTERVAL_MS
                await this.updateState()
                return
            }

            this.pollDelay = Math.min(
                this.pollDelay * 1.5,
                POLL_INTERVAL_MS * 5
            )
        } catch (err) {
            if (!this.isConnected) return
            console.error(err)
            this.pollDelay = Math.min(this.pollDelay * 2, POLL_INTERVAL_MS * 10)
        } finally {
            if (this.isConnected) {
                this.polling = false
                this.syncPolling()
            }
        }
    }

    private async handleApproveAction() {
        if (this.isSigning || this.isApproving) return

        if (this.status === 'signed') {
            return this.handleExecute()
        }

        if (this.status === 'awaiting-signature') {
            showToast(
                'Awaiting external signature',
                'Approve the request with your signing provider. This page will update automatically.',
                'info'
            )
            return
        }

        if (this.status !== 'pending') {
            return
        }

        return this.handleSign()
    }

    private async handleSign() {
        if (!this.reviewedHash) {
            showToast(
                'Cannot approve',
                'The transaction shown does not match the hash that would be signed',
                'error'
            )
            return
        }
        if (!this.canSubmit) {
            showToast(
                'Read-only wallet',
                'This wallet can read but not submit transactions',
                'error'
            )
            return
        }
        this.isSigning = true

        try {
            const currentOrigin = await detectCurrentOrigin()
            const userClient = await createUserClient(
                await stateManager.accessToken.get(currentOrigin)
            )
            const result: SignResult = await userClient.request({
                method: 'sign',
                params: {
                    transactionId: this.transactionId,
                    partyId: this.partyId,
                    preparedTransactionHash: this.reviewedHash,
                },
            })

            if (result.status === 'signed') {
                await this.updateState()
                return this.handleExecute()
            }
            await this.updateState()
        } catch (err) {
            console.error(err)
            handleErrorToast(err, { message: 'Error signing activity' })
            await this.updateState()
        } finally {
            this.isSigning = false
        }
    }

    private async handleExecute() {
        this.isApproving = true

        try {
            const currentOrigin = await detectCurrentOrigin()
            const userClient = await createUserClient(
                await stateManager.accessToken.get(currentOrigin)
            )
            await userClient.request({
                method: 'execute',
                params: {
                    transactionId: this.transactionId,
                    partyId: this.partyId,
                },
            })

            showToast('', 'Activity executed successfully', 'success')
            this.closeOrGoToList()
        } catch (err) {
            console.error(err)
            handleErrorToast(err, { message: 'Error submitting transaction' })
            await this.updateState()
        } finally {
            this.isApproving = false
        }
    }

    private async handleReject() {
        if (!confirm(`Reject pending activity "${this.commandId}"?`)) {
            return
        }

        this.isDeleting = true

        try {
            const currentOrigin = await detectCurrentOrigin()
            const userClient = await createUserClient(
                await stateManager.accessToken.get(currentOrigin)
            )
            await userClient.request({
                method: 'deleteTransaction',
                params: { transactionId: this.transactionId },
            })

            showToast('', 'Activity rejected successfully', 'success')
            this.closeOrGoToList()
        } catch (err) {
            console.error(err)
            handleErrorToast(err, { message: 'Error rejecting activity' })
            await this.updateState()
        } finally {
            this.isDeleting = false
        }
    }

    /** Shows how a prepared transaction would be presented for approval, without loading or signing it. */
    private async showPreview(tx: string) {
        this.commandId = 'preview'
        this.status = 'preview'
        this.disabled = true
        this.tx = tx
        this.previewNotice =
            'This is a preview, not a transaction to sign. Nothing is submitted.'
        let hash: string
        try {
            hash = await previewTransactionHash(tx)
        } catch (error) {
            console.error('Error hashing prepared transaction:', error)
            this.parseTransaction()
            this.clearSigning = null
            this.reviewedHash = null
            this.hashMismatch = false
            this.txHash = ''
            this.clearSigningError =
                error instanceof Error ? error.message : String(error)
            return
        }
        await this.describeTransaction(hash)
    }

    /**
     * Describes `this.tx` when it hashes to `claimedHash`. Once `clearSign` has checked it, that hash
     * is the one a later sign request sends.
     */
    private async describeTransaction(claimedHash: string) {
        this.parseTransaction()
        let descriptors: Awaited<ReturnType<typeof listDescriptors>> = []
        try {
            descriptors = await listDescriptors()
        } catch (error) {
            console.error('Failed to load clear-signing descriptors:', error)
        }
        try {
            this.clearSigning = await clearSign({
                payload: {
                    kind: SigningPayloadKind.CantonPreparedTransaction,
                    preparedTransaction: this.tx,
                    preparedTransactionHash: claimedHash,
                    hashingSchemeVersion: await claimedScheme(
                        this.tx,
                        claimedHash
                    ),
                },
                descriptors,
            })
            this.clearSigningError = null
            this.reviewedHash = claimedHash
            this.hashMismatch = false
            this.txHash = claimedHash
        } catch (error) {
            console.error('Error describing prepared transaction:', error)
            this.clearSigning = null
            if (isHashFailure(error)) {
                this.reviewedHash = null
                this.hashMismatch = true
                this.clearSigningError = null
                this.txHash = claimedHash
                return
            }
            // clearSign checks the hash before it describes, so the hash matched and approval
            // stays available. The detail view shows why the description failed.
            this.reviewedHash = claimedHash
            this.hashMismatch = false
            this.txHash = claimedHash
            this.clearSigningError =
                error instanceof Error ? error.message : String(error)
        }
    }

    private parseTransaction() {
        try {
            this.txParsed = parsePreparedTransaction(this.tx)
        } catch (error) {
            console.error('Error parsing prepared transaction:', error)
            this.txParsed = null
        }
    }

    protected render() {
        return html`
            ${
                this.previewNotice
                    ? html`<div class="alert alert-warning" role="alert">
                          ${this.previewNotice}
                      </div>`
                    : ''
            }
            ${
                this.hashMismatch
                    ? html`<div class="alert alert-danger" role="alert">
                          The transaction shown does not match the hash that
                          would be signed. Approval is disabled.
                      </div>`
                    : ''
            }
            ${
                this.walletCapabilityMessage
                    ? html`<div class="alert alert-warning" role="alert">
                          ${this.walletCapabilityMessage}
                      </div>`
                    : ''
            }
            ${
                this.failureReason && this.status !== 'executed'
                    ? html`<div class="alert alert-warning" role="alert">
                          ${this.failureReason}
                      </div>`
                    : ''
            }
            <wg-transaction-detail
                .help=${PAGE_HELP.approve}
                .commandId=${this.commandId}
                .status=${this.status}
                .txHash=${this.txHash}
                .tx=${this.tx}
                .parsed=${this.txParsed}
                .clearSigning=${this.clearSigning}
                .clearSigningError=${this.clearSigningError}
                .createdAt=${this.createdAt}
                .signedAt=${this.signedAt}
                .origin=${this.origin}
                .externalTxId=${this.externalTxId}
                .backHref=${toRelHref(ACTIVITIES_PAGE_REDIRECT)}
                .isApproving=${this.isApproving}
                .isDeleting=${this.isDeleting}
                .isSigning=${this.isSigning}
                .submitFailed=${!!this.failureReason}
                .disabled=${this.disabled || this.hashMismatch}
                @transaction-approve=${this.handleApproveAction}
                @transaction-delete=${this.handleReject}
            ></wg-transaction-detail>
        `
    }
}

// UNSUPPORTED_PAYLOAD is one too: clearSign did not check the hash, so nothing ties a description to
// what would be signed.
const HASH_FAILURES: readonly ClearSigningErrorCode[] = [
    'UNSUPPORTED_PAYLOAD',
    'HASH_MISMATCH',
    'HASH_UNVERIFIABLE',
]

/** True when `clearSign` could not tie the description to the hash that would be signed. */
function isHashFailure(error: unknown): boolean {
    const code = (error as { code?: unknown } | null)?.code
    return HASH_FAILURES.some((failure) => failure === code)
}

// The schemes the gateway can be configured to prepare with, V3 being the default.
const SCHEMES: readonly HashingSchemeVersion[] = [
    'HASHING_SCHEME_VERSION_V3',
    'HASHING_SCHEME_VERSION_V2',
]

/**
 * The scheme `claimedHash` was computed under: the first of V3 and V2 under which the transaction
 * hashes to it. The stored transaction does not record the scheme it was prepared with, so it is
 * recovered from the hash. When neither matches, or the transaction cannot be hashed, V3 is
 * returned and `clearSign` reports the failure.
 */
async function claimedScheme(
    preparedTransaction: string,
    claimedHash: string
): Promise<HashingSchemeVersion> {
    for (const scheme of SCHEMES) {
        try {
            if (
                (await transactionHash(preparedTransaction, scheme)) ===
                claimedHash
            ) {
                return scheme
            }
        } catch {
            break
        }
    }
    return 'HASHING_SCHEME_VERSION_V3'
}

/** The scheme V3 hash of a prepared transaction, base64. A preview has no hash from a participant. */
function previewTransactionHash(preparedTransaction: string): Promise<string> {
    return transactionHash(preparedTransaction, 'HASHING_SCHEME_VERSION_V3')
}

async function transactionHash(
    preparedTransaction: string,
    scheme: HashingSchemeVersion
): Promise<string> {
    const digest = await computePreparedTransactionHash(
        preparedTransaction,
        scheme
    )
    let binary = ''
    for (let i = 0; i < digest.byteLength; i++) {
        binary += String.fromCharCode(digest[i] ?? 0)
    }
    return btoa(binary)
}
