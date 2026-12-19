// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    TRANSFER_INSTRUCTION_INTERFACE_ID,
    type Transfer,
    type TransferInstructionView,
} from '@canton-network/core-token-standard'
import {
    REQUESTED_AT_SKEW_MS,
    TokenStandardService,
} from '@canton-network/core-token-standard-service'
import type { PartyId } from '@canton-network/core-types'
import { Decimal } from 'decimal.js'

import { findAsset } from '../../asset/index.ts'
import type { PreparedCommand } from '../../transactions/types.ts'
import { parseAssets, ParsedURL } from '../../utils/url.ts'
import type { TokenNamespaceConfig } from '../namespace.ts'
import { ProxyDelegationNamespace } from './proxyDelegation.ts'
import type {
    TransferAllocationChoiceParams,
    TransferFactoryV1,
    TransferParamsV1,
} from './types.ts'

const DEFAULT_EXPIRATION_MS = 24 * 60 * 60 * 1000

export class TransferNamespace {
    public readonly delegatedProxy: ProxyDelegationNamespace
    constructor(private readonly sdkContext: TokenNamespaceConfig) {
        this.delegatedProxy = new ProxyDelegationNamespace(sdkContext)
    }

    async pending(partyId: PartyId) {
        return await this.sdkContext.tokenStandardService.listContractsByInterface<TransferInstructionView>(
            TRANSFER_INSTRUCTION_INTERFACE_ID,
            partyId
        )
    }

    async accept(
        params: TransferAllocationChoiceParams
    ): Promise<PreparedCommand> {
        const [ExerciseCommand, disclosedContracts] =
            await this.sdkContext.tokenStandardService.transfer.createAcceptTransferInstruction(
                params.transferInstructionCid,
                new ParsedURL(this.sdkContext.commonCtx, params.registryUrl)
            )
        return [{ ExerciseCommand }, disclosedContracts]
    }

    async withdraw(
        params: TransferAllocationChoiceParams
    ): Promise<PreparedCommand> {
        const [ExerciseCommand, disclosedContracts] =
            await this.sdkContext.tokenStandardService.transfer.createWithdrawTransferInstruction(
                params.transferInstructionCid,
                new ParsedURL(this.sdkContext.commonCtx, params.registryUrl)
            )
        return [{ ExerciseCommand }, disclosedContracts]
    }

    async reject(
        params: TransferAllocationChoiceParams
    ): Promise<PreparedCommand> {
        const [ExerciseCommand, disclosedContracts] =
            await this.sdkContext.tokenStandardService.transfer.createRejectTransferInstruction(
                params.transferInstructionCid,
                new ParsedURL(this.sdkContext.commonCtx, params.registryUrl)
            )
        return [{ ExerciseCommand }, disclosedContracts]
    }

    /** @deprecated use sdk.token.v2.transfer.create instead */
    async createV2(
        params: TransferParamsV1
    ): Promise<PreparedCommand<'ExerciseCommand'>> {
        const assets = parseAssets(
            this.sdkContext.commonCtx,
            await this.sdkContext.tokenStandardService.registriesToAssets(
                this.sdkContext.registryUrls
            )
        )

        const asset = findAsset(
            assets,
            params.instrumentId,
            this.sdkContext.commonCtx.error,
            new ParsedURL(this.sdkContext.commonCtx, params.registryUrl)
        )

        const [transferCommand, disclosedContracts] =
            await this.sdkContext.tokenStandardService.v2.transfer.createTransfer(
                {
                    sender: this.sdkContext.tokenStandardService.core.toBasicAccount(
                        params.sender
                    ),
                    receiver:
                        this.sdkContext.tokenStandardService.core.toBasicAccount(
                            params.recipient
                        ),
                    amount: params.amount,
                    instrumentAdmin: asset.admin,
                    instrumentId: asset.id,
                },
                asset.registryUrl
            )
        return [{ ExerciseCommand: transferCommand }, disclosedContracts]
    }

    async create(
        params: TransferParamsV1
    ): Promise<PreparedCommand<'ExerciseCommand'>> {
        const assets = parseAssets(
            this.sdkContext.commonCtx,
            await this.sdkContext.tokenStandardService.registriesToAssets(
                this.sdkContext.registryUrls
            )
        )

        const asset = findAsset(
            assets,
            params.instrumentId,
            this.sdkContext.commonCtx.error,
            new ParsedURL(this.sdkContext.commonCtx, params.registryUrl)
        )

        const [transferCommand, disclosedContracts] =
            await this.sdkContext.tokenStandardService.transfer.createTransfer(
                params.sender,
                params.recipient,
                params.amount,
                asset.admin,
                asset.id,
                asset.registryUrl,
                params.inputUtxos,
                params.memo,
                params.expirationDate,
                params.meta
            )

        return [{ ExerciseCommand: transferCommand }, disclosedContracts]
    }

    /**
     * Prices a transfer with the registry's transfer factory, for a contract of
     * your own that exercises `TransferFactory_Transfer` as one of its steps.
     * Selects input holdings like `create` does. Unlike `create`, the transfer's
     * metadata only carries a memo when one is given, so it can match a transfer
     * your contract builds.
     */
    async factory(params: TransferParamsV1): Promise<TransferFactoryV1> {
        const { tokenStandardService, commonCtx } = this.sdkContext
        const assets = parseAssets(
            commonCtx,
            await tokenStandardService.registriesToAssets(
                this.sdkContext.registryUrls
            )
        )

        const asset = findAsset(
            assets,
            params.instrumentId,
            commonCtx.error,
            new ParsedURL(commonCtx, params.registryUrl)
        )

        const inputHoldingCids =
            await tokenStandardService.core.getInputHoldingsCids({
                sender: params.sender,
                instrumentAdmin: asset.admin,
                instrumentId: asset.id,
                inputUtxos: params.inputUtxos ?? [],
                amount: new Decimal(params.amount),
            })

        const transfer: Transfer = {
            sender: params.sender,
            receiver: params.recipient,
            amount: params.amount,
            instrumentId: { admin: asset.admin, id: asset.id },
            requestedAt: new Date(
                Date.now() - REQUESTED_AT_SKEW_MS
            ).toISOString(),
            executeBefore: (
                params.expirationDate ??
                new Date(Date.now() + DEFAULT_EXPIRATION_MS)
            ).toISOString(),
            inputHoldingCids: inputHoldingCids as Transfer['inputHoldingCids'],
            meta: {
                values: {
                    ...(params.memo !== undefined && {
                        [TokenStandardService.MEMO_KEY]: params.memo,
                    }),
                    ...params.meta?.values,
                },
            },
        }

        const { factoryId, transferKind, choiceContext } =
            await tokenStandardService.transfer.fetchTransferFactoryChoiceContext(
                asset.registryUrl,
                {
                    expectedAdmin: asset.admin,
                    transfer,
                    extraArgs: {
                        context: { values: {} },
                        meta: { values: {} },
                    },
                }
            )

        return {
            factoryId,
            transferKind,
            transfer,
            context: { values: choiceContext.choiceContextData.values ?? {} },
            disclosedContracts: choiceContext.disclosedContracts,
        }
    }
}
