// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { Key } from '@canton-network/core-wallet-user-rpc-client'
import { html, nothing, type PropertyValues } from 'lit'
import { customElement, property, state } from 'lit/decorators.js'
import { live } from 'lit/directives/live.js'

import { chevronDownIcon } from '../icons/index.ts'
import { BaseElement } from '../internal/base-element.ts'
import {
    excerpt,
    filterKeys,
    fingerprintKeys,
    type KeyFingerprints,
} from '../logic/keys.ts'
import { listPlacement, type ListSide } from '../logic/list-placement.ts'
import './copy-button.ts'

// As in the stylesheet of the form around the picker
const LIST_MAX_HEIGHT = '16rem'

export class KeyChangeEvent extends Event {
    constructor(public value: string) {
        super('key-change', { bubbles: true, composed: true })
    }
}

/**
 * A required autocomplete of a signing provider's keys, which can be many.
 * Its list shows every key's name and an excerpt of its public key, which
 * tells apart keys of the same name; typing narrows it by name, and pasting a
 * whole public key or fingerprint narrows it to that key.
 * The public key and fingerprint of the selected key show below it.
 *
 * It renders into the light DOM, so its input stays in the form around it,
 * which then validates it, and the styles of that form's shadow root apply.
 */
export
@customElement('wg-key-picker')
class WgKeyPicker extends BaseElement {
    @property({ type: Array }) accessor keys: Key[] = []
    /** The selected key's value, or '' when none is selected */
    @property() accessor value = ''
    /** The property of a key that is its value */
    @property() accessor valueKey: 'id' | 'publicKey' = 'publicKey'
    /** The id of the input, which the label points to */
    @property() accessor fieldId = ''
    @property() accessor label = ''
    /** The text shown while no key is selected */
    @property() accessor placeholder = ''
    @property({ type: Boolean }) accessor disabled = false
    /** Shows a spinner in the input */
    @property({ type: Boolean }) accessor loading = false

    /** What the user typed, or `undefined` while the input shows the selection */
    @state() private accessor query: string | undefined
    @state() private accessor open = false
    /** The index of the option that Enter selects */
    @state() private accessor active = 0
    /** `undefined` while they are being worked out */
    @state() private accessor fingerprints: KeyFingerprints | undefined
    /** The side the open list opened on, which it keeps while filtered */
    private listSide: ListSide | undefined

    protected createRenderRoot(): HTMLElement {
        return this
    }

    protected willUpdate(changed: PropertyValues<this>) {
        super.willUpdate(changed)
        if (changed.has('keys')) {
            this.close()
            this.fingerprints = undefined
            const keys = this.keys
            void fingerprintKeys(keys.map((key) => key.publicKey)).then(
                (fingerprints) => {
                    // Keys that arrived since have their own fingerprints coming
                    if (this.keys === keys) {
                        this.fingerprints = fingerprints
                    }
                }
            )
        }
        if (changed.has('disabled') && this.disabled) {
            this.close()
        }
    }

    protected updated(changed: PropertyValues<this>) {
        super.updated(changed)
        const list = this.querySelector<HTMLElement>('.key-options')
        if (!list) {
            this.listSide = undefined
            return
        }
        this.placeList(list)
    }

    /**
     * Opens the list on the side of the input with room for it, and no
     * taller than that room, as a browser popup can be too small for it
     */
    private placeList(list: HTMLElement) {
        const input = this.querySelector('[role="combobox"]')
        if (!input) return
        // The list's height picks its side, so it is measured only as it
        // opens, when the stylesheet alone caps it
        const { side, maxHeight } = listPlacement(
            input.getBoundingClientRect(),
            window.innerHeight,
            this.listSide ? 0 : list.offsetHeight,
            this.listSide
        )
        this.listSide = side
        list.classList.toggle('above', side === 'above')
        list.style.maxHeight = `min(${LIST_MAX_HEIGHT}, ${maxHeight}px)`
    }

    private get options(): Key[] {
        return filterKeys(
            this.keys,
            this.query ?? '',
            this.fingerprints ?? new Map()
        )
    }

    /** Also the id of the message shown instead of an empty list */
    private get listboxId() {
        return `${this.fieldId}-listbox`
    }

    private optionId(index: number) {
        return `${this.fieldId}-option-${index}`
    }

    /**
     * The id of an option's public key excerpt, which describes the option
     * rather than adding to its name
     */
    private optionKeyId(index: number) {
        return `${this.optionId(index)}-key`
    }

    /** Opens the full list at the selected key */
    private openList() {
        this.open = true
        this.activate(
            Math.max(
                this.options.findIndex(
                    (key) => key[this.valueKey] === this.value
                ),
                0
            )
        )
    }

    /**
     * Makes the option active and scrolls the list to it. Hovering an option
     * makes it active without this, as scrolling would move it from under
     * the pointer.
     */
    private activate(index: number) {
        this.active = index
        void this.updateComplete.then(() =>
            this.querySelector(`#${this.optionId(index)}`)?.scrollIntoView({
                block: 'nearest',
            })
        )
    }

    private close() {
        this.open = false
        this.query = undefined
        this.active = 0
    }

    private select(key: Key) {
        this.close()
        this.dispatchEvent(new KeyChangeEvent(key[this.valueKey]))
    }

    private onInput(event: InputEvent) {
        this.query = (event.target as HTMLInputElement).value
        this.open = true
        this.activate(0)
    }

    private onKeydown(event: KeyboardEvent) {
        // The keys belong to the input method while it composes
        if (event.isComposing) return
        switch (event.key) {
            case 'ArrowDown':
            case 'ArrowUp': {
                event.preventDefault()
                if (!this.open) {
                    this.openList()
                    return
                }
                const step = event.key === 'ArrowDown' ? 1 : -1
                const last = this.options.length - 1
                this.activate(Math.min(Math.max(this.active + step, 0), last))
                return
            }
            case 'Enter': {
                // While the list is open or a search typed, Enter picks
                // instead of submitting the form
                if (!this.open && this.query === undefined) return
                event.preventDefault()
                const key = this.options[this.active]
                if (key) this.select(key)
                return
            }
            case 'Escape':
                if (this.open || this.query !== undefined) {
                    event.preventDefault()
                    this.close()
                }
                return
        }
    }

    protected render() {
        const selected = this.keys.find(
            (key) => key[this.valueKey] === this.value
        )
        const options = this.options
        const selectedFingerprint =
            selected && this.fingerprints?.get(selected.publicKey)

        return html`
            <div class="field-group d-flex flex-column">
                <label for=${this.fieldId} class="form-label field-label mb-0">
                    ${this.label} <span class="required">*</span>
                </label>
                <div class="select-wrap">
                    <input
                        .value=${live(this.query ?? selected?.name ?? '')}
                        @input=${this.onInput}
                        @keydown=${this.onKeydown}
                        @click=${(event: MouseEvent) => {
                            if (this.open) {
                                // A click in a search places the caret
                                if (this.query === undefined) this.close()
                                return
                            }
                            this.openList()
                            // So that typing or pasting replaces the selection
                            const input = event.target as HTMLInputElement
                            input.select()
                        }}
                        @focusout=${() => this.close()}
                        ?disabled=${this.disabled}
                        class="form-select field-control"
                        id=${this.fieldId}
                        type="text"
                        role="combobox"
                        autocomplete="off"
                        spellcheck="false"
                        aria-autocomplete="list"
                        aria-expanded=${this.open ? 'true' : 'false'}
                        aria-controls=${this.open ? this.listboxId : nothing}
                        aria-activedescendant=${
                            this.open && options[this.active]
                                ? this.optionId(this.active)
                                : nothing
                        }
                        placeholder=${
                            this.open
                                ? 'Search by name, public key or fingerprint'
                                : this.placeholder
                        }
                        required
                    />
                    ${
                        this.loading
                            ? html`<div
                                  class="spinner d-inline position-absolute top-50"
                              >
                                  <span
                                      class="spinner-border spinner-border-sm"
                                      aria-hidden="true"
                                  ></span>
                              </div>`
                            : nothing
                    }
                    <span class="select-chevron">${chevronDownIcon}</span>
                    ${this.open ? this.renderList(options, selected) : nothing}
                </div>
                ${
                    selected
                        ? html`<div class="key-details">
                              ${this.renderDetail(
                                  'Public key',
                                  selected.publicKey
                              )}
                              ${
                                  selectedFingerprint
                                      ? this.renderDetail(
                                            'Fingerprint',
                                            selectedFingerprint
                                        )
                                      : nothing
                              }
                          </div>`
                        : nothing
                }
            </div>
        `
    }

    private renderList(options: Key[], selected: Key | undefined) {
        // Keeps the focus in the input, whose focusout would otherwise close
        // the list before a click on an option or the scrollbar lands
        const keepFocus = (event: MouseEvent) => event.preventDefault()
        if (options.length === 0) {
            return html`<div
                class="key-options key-options-empty"
                id=${this.listboxId}
                role="status"
                @mousedown=${keepFocus}
            >
                ${this.keys.length === 0 ? 'No keys' : 'No matching keys'}
            </div>`
        }
        return html`<ul
            class="key-options"
            id=${this.listboxId}
            role="listbox"
            aria-label=${this.label}
            @mousedown=${keepFocus}
        >
            ${options.map(
                (key, index) =>
                    html`<li
                        class="key-option ${index === this.active ? 'active' : ''}"
                        id=${this.optionId(index)}
                        role="option"
                        aria-selected=${key === selected ? 'true' : 'false'}
                        @click=${() => this.select(key)}
                        aria-describedby=${this.optionKeyId(index)}
                        @mousemove=${() => {
                            this.active = index
                        }}
                    >
                        <span class="key-option-name">${key.name}</span>
                        <span
                            class="key-option-key"
                            id=${this.optionKeyId(index)}
                            aria-hidden="true"
                            >${excerpt(key.publicKey)}</span
                        >
                    </li>`
            )}
        </ul>`
    }

    private renderDetail(label: string, value: string) {
        return html`<div class="key-detail">
            <span class="key-detail-label">${label}</span>
            <span class="key-detail-value">${excerpt(value)}</span>
            <wg-copy-button
                .value=${value}
                label="Copy ${label.toLowerCase()}"
            ></wg-copy-button>
        </div>`
    }
}
