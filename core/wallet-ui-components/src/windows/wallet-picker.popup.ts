// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * Entry of the script that runs inside the wallet picker popup. Import it with
 * `?bundled-script` only: importing it directly renders the picker in the page.
 */
import { WalletPicker } from '../components/wallet-picker.ts'

const picker = new WalletPicker()
picker.style.width = '100%'
picker.style.height = '100%'
document.body.append(picker)
