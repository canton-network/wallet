// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { ParentWindowOriginManager } from '@canton-network/core-origin-manager'

interface PopupOptions {
    title?: string
    target?: string
    width?: number
    height?: number
    screenX?: number
    screenY?: number
}

/** A page rendered by a self-contained script, see `?bundled-script` imports */
interface PopupScript {
    script: string
}

let globalPopupInstance: WindowProxy | undefined

class PopupInstance {
    /** Handshake with the wallet page the popup was last pointed at. */
    private originManager: ParentWindowOriginManager | undefined

    static getInstance() {
        if (!globalPopupInstance || globalPopupInstance.closed) {
            console.log('[PopupInstance] Creating new global popup instance')
            const win = window.open(
                '',
                'wallet-popup',
                `width=400,height=600,screenX=200,screenY=200`
            )
            if (!win) throw new Error('Failed to open popup window')
            globalPopupInstance = win
        }
        return globalPopupInstance
    }

    constructor() {
        // pagehide fires on reload/close and, unlike unload, keeps the bfcache usable
        window.addEventListener('pagehide', () => {
            this.stopHandshake()
            if (globalPopupInstance) {
                console.log(
                    '[PopupInstance] Closing popup instance on pagehide'
                )
                globalPopupInstance.close()
                globalPopupInstance = undefined
            }
        })
    }

    open(url: string | URL): WindowProxy
    open(page: PopupScript, options?: PopupOptions): WindowProxy
    open(
        urlOrPage: string | URL | PopupScript,
        options?: PopupOptions
    ): WindowProxy {
        if (typeof urlOrPage === 'string' || urlOrPage instanceof URL) {
            const win = PopupInstance.getInstance()
            const url = urlOrPage.toString()
            const childOrigin = new URL(url).origin
            this.stopHandshake()
            win.location.href = url

            // Tells the wallet page this window's origin. The page may not have
            // loaded yet, so the manager repeats the handshake until it ACKs.
            // Every open needs a new one, as the popup loads a new page.
            const originManager = new ParentWindowOriginManager({
                childWindow: win,
                userHandshakeCallback: () => originManager.removeListener(),
            })
            this.originManager = originManager
            originManager.connect(childOrigin)

            win.focus()
            return win
        } else {
            const pageUrl = this.getPageUrl(urlOrPage, options)
            const win = PopupInstance.getInstance()
            this.stopHandshake()
            win.location.href = pageUrl
            win.focus()
            return win
        }
    }

    close() {
        console.log('[PopupInstance] Closing popup instance')
        this.stopHandshake()
        if (globalPopupInstance) globalPopupInstance.close()
    }

    private stopHandshake() {
        this.originManager?.removeListener()
        this.originManager = undefined
    }

    private getPageUrl(page: PopupScript, options?: PopupOptions): string {
        const { title = 'Custom Popup' } = options || {}

        const html = `<!DOCTYPE html>
    <html>
        <head>
            <title>${title}</title>
            <style>
                html, body {
                    margin: 0;
                    padding: 0;
                    width: 100%;
                    height: 100%;
                }

                body {
                    display: flex;
                }
            </style>
        </head>
        <body>
        </body>

        <script>
            ${this.escapeInlineScript(page.script)}

            URL.revokeObjectURL(window.location.href)
        </script>
    </html>`

        return URL.createObjectURL(new Blob([html], { type: 'text/html' }))
    }

    /**
     * Keeps the HTML parser from ending the inline script early. These
     * sequences only occur within literals, where `\x3C` is the same as `<`.
     */
    private escapeInlineScript(script: string): string {
        return script.replace(/<(?=\/script|script|!--)/gi, '\\x3C')
    }
}

export const popup = new PopupInstance()
