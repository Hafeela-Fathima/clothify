import { useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import {
    CODE_PATTERN,
    createEmptyProductForm,
    createEmptyVariant,
    getProduct,
    isProductCodeAvailable,
    isSkuAvailable,
    normalizeCode,
    productToForm,
    saveProduct,
    suggestProductCode,
    suggestSku,
} from '../services/productService'

/* =====================================================================
   ProductForm - add or edit one product with its size/colour variants.

   Props:
     productId            null = add a new product, or the id of the product to edit
     categorySuggestions  optional list of existing categories (for the Category box)
     onSaved(productId)   called after a successful save
     onCancel()           called when the person cancels

   The parent page should render it with a key, so it resets properly:
     <ProductForm key={productId ?? 'new'} productId={productId} ... />
   ===================================================================== */

let keyCounter = 0
const nextKey = () => {
    keyCounter += 1
    return `v${keyCounter}`
}

// Gives every variant row a stable key for React (the key is never sent to the database).
const withKeys = (form) => ({
    ...form,
    variants: form.variants.map((variant) => ({ ...variant, _key: nextKey() })),
})

const comboOf = (variant) =>
    `${String(variant.size).trim().toLowerCase()}|${String(variant.colour).trim().toLowerCase()}`

export default function ProductForm({
    productId = null,
    categorySuggestions = [],
    onSaved,
    onCancel,
}) {
    const { isOwner } = useAuth()
    const isEdit = Boolean(productId)

    const [form, setForm] = useState(null)
    const [loading, setLoading] = useState(true)
    const [loadError, setLoadError] = useState('')
    const [saving, setSaving] = useState(false)
    const [errors, setErrors] = useState([])

    const [suggestedCode, setSuggestedCode] = useState('')
    const [suggesting, setSuggesting] = useState(false)
    const [codeCheck, setCodeCheck] = useState(null) // { code, free }
    const [skuInfo, setSkuInfo] = useState({}) // { [variantKey]: { sku, free } }

    const [quickSizes, setQuickSizes] = useState('')
    const [quickColour, setQuickColour] = useState('')
    const [quickMessage, setQuickMessage] = useState('')

    const loadedFor = useRef(null)
    const errorRef = useRef(null)

    /* ---------- Load the product (edit) or get a suggested ID (add) ---------- */
    useEffect(() => {
        const key = productId ?? 'new'
        // Guard so the ID suggestion is requested only once (React dev mode runs effects twice).
        if (loadedFor.current === key) return
        loadedFor.current = key

        async function load() {
            try {
                if (productId) {
                    const product = await getProduct(productId)
                    setForm(withKeys(productToForm(product)))
                } else {
                    const code = await suggestProductCode()
                    setSuggestedCode(code)
                    setForm({ ...createEmptyProductForm(), product_code: code })
                }
            } catch (error) {
                setLoadError(error.message)
            } finally {
                setLoading(false)
            }
        }

        load()
    }, [productId])

    /* ---------- Check a typed product ID while the person types ---------- */
    const productCode = form?.product_code ?? ''
    const hasForm = Boolean(form)

    useEffect(() => {
        if (isEdit || !hasForm) return
        const code = normalizeCode(productCode)
        if (!code || code === suggestedCode || code.length < 2 || code.length > 30) return
        if (!CODE_PATTERN.test(code)) return

        let cancelled = false
        const timer = setTimeout(async () => {
            try {
                const free = await isProductCodeAvailable(code)
                if (!cancelled) setCodeCheck({ code, free })
            } catch {
                // Ignore here. The database checks again when saving.
            }
        }, 450)

        return () => {
            cancelled = true
            clearTimeout(timer)
        }
    }, [isEdit, hasForm, productCode, suggestedCode])

    /* ---------- Scroll to the error box when errors appear ---------- */
    useEffect(() => {
        if (errors.length > 0) {
            errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        }
    }, [errors])

    /* ---------- SKUs used twice inside this form ---------- */
    const variants = form?.variants
    const duplicateSkus = useMemo(() => {
        const counts = {}
            ; (variants ?? []).forEach((variant) => {
                const sku = normalizeCode(variant.sku)
                if (sku) counts[sku] = (counts[sku] || 0) + 1
            })
        return new Set(Object.keys(counts).filter((sku) => counts[sku] > 1))
    }, [variants])

    /* ---------- Status text under the Product ID box ---------- */
    const cleanCode = normalizeCode(productCode)
    let codeStatus = 'none'
    if (!isEdit && cleanCode) {
        if (cleanCode === suggestedCode) codeStatus = 'suggested'
        else if (cleanCode.length < 2 || cleanCode.length > 30 || !CODE_PATTERN.test(cleanCode)) codeStatus = 'invalid'
        else if (codeCheck?.code === cleanCode) codeStatus = codeCheck.free ? 'available' : 'taken'
        else codeStatus = 'checking'
    }

    /* ---------- Form changes ---------- */
    function updateField(name, value) {
        setForm((prev) => ({ ...prev, [name]: value }))
    }

    function handleCodeChange(value) {
        const code = value.toUpperCase().replace(/\s/g, '')
        setForm((prev) => ({
            ...prev,
            product_code: code,
            // New variants whose SKU was not typed by hand follow the product ID.
            variants: prev.variants.map((variant) =>
                !variant.id && !variant.skuTouched
                    ? { ...variant, sku: suggestSku(code, variant.size, variant.colour) }
                    : variant
            ),
        }))
    }

    async function handleSuggestAgain() {
        setSuggesting(true)
        try {
            const code = await suggestProductCode()
            setSuggestedCode(code)
            handleCodeChange(code)
        } catch (error) {
            setErrors([error.message])
        } finally {
            setSuggesting(false)
        }
    }

    function updateVariant(index, patch) {
        setForm((prev) => ({
            ...prev,
            variants: prev.variants.map((variant, i) => {
                if (i !== index) return variant
                const next = { ...variant, ...patch }
                const sizeOrColourChanged = 'size' in patch || 'colour' in patch
                if (!next.id && !next.skuTouched && sizeOrColourChanged) {
                    next.sku = suggestSku(prev.product_code, next.size, next.colour)
                }
                return next
            }),
        }))
    }

    function handleSkuChange(index, value) {
        const sku = value.toUpperCase().replace(/\s/g, '')
        updateVariant(index, { sku, skuTouched: sku !== '' })
    }

    async function handleSkuBlur(variant) {
        if (variant.id) return
        const sku = normalizeCode(variant.sku)
        if (!sku || !CODE_PATTERN.test(sku)) return

        try {
            const free = await isSkuAvailable(sku)
            setSkuInfo((prev) => ({ ...prev, [variant._key]: { sku, free } }))
        } catch {
            // Ignore here. The database checks again when saving.
        }
    }

    function addVariant() {
        setForm((prev) => ({
            ...prev,
            variants: [...prev.variants, { ...createEmptyVariant(), _key: nextKey() }],
        }))
    }

    function removeVariant(index) {
        // Only variants that are not saved yet can be removed.
        setForm((prev) => ({
            ...prev,
            variants: prev.variants.filter((_, i) => i !== index),
        }))
    }

    function handleQuickAdd() {
        const sizes = quickSizes
            .split(/[,\s]+/)
            .map((size) => size.trim().toUpperCase())
            .filter(Boolean)
        const colour = quickColour.trim()

        if (sizes.length === 0 || !colour) {
            setQuickMessage('Enter the sizes (for example S, M, L, XL) and one colour.')
            return
        }

        const existing = new Set(form.variants.map(comboOf))
        const added = []

        sizes.forEach((size) => {
            const combo = comboOf({ size, colour })
            if (existing.has(combo)) return
            existing.add(combo)
            added.push({
                ...createEmptyVariant(),
                _key: nextKey(),
                size,
                colour,
                sku: suggestSku(form.product_code, size, colour),
            })
        })

        if (added.length === 0) {
            setQuickMessage('Those sizes already exist for this colour.')
            return
        }

        setForm((prev) => ({ ...prev, variants: [...prev.variants, ...added] }))
        setQuickSizes('')
        setQuickMessage(`${added.length} variant${added.length === 1 ? '' : 's'} added below.`)
    }

    /* ---------- Save ---------- */
    async function handleSubmit(event) {
        event.preventDefault()
        if (saving) return

        setErrors([])
        setSaving(true)
        try {
            const id = await saveProduct(form)
            if (onSaved) onSaved(id)
        } catch (error) {
            setErrors(error.validationErrors ?? [error.message])
        } finally {
            setSaving(false)
        }
    }

    /* ---------- Loading and load-error screens ---------- */
    if (loading) {
        return (
            <div className="form-loading" role="status">
                <span className="spinner spinner-dark" />
                <span>{isEdit ? 'Loading product...' : 'Preparing the form...'}</span>
            </div>
        )
    }

    if (loadError || !form) {
        return (
            <div className="form-loading">
                <div className="alert alert-error" role="alert">
                    {loadError || 'This product could not be loaded.'}
                </div>
                <button type="button" className="btn btn-outline" onClick={onCancel}>
                    Close
                </button>
            </div>
        )
    }

    /* ---------- The form ---------- */
    return (
        <form className="product-form" onSubmit={handleSubmit} noValidate>
            {/* ---- Basic details ---- */}
            <section className="form-section">
                <h3>Product details</h3>

                <div className="form-grid">
                    <div className="field">
                        <label htmlFor="pf-code">Product ID *</label>
                        <div className="input-with-button">
                            <input
                                id="pf-code"
                                type="text"
                                value={form.product_code}
                                onChange={(e) => handleCodeChange(e.target.value)}
                                readOnly={isEdit}
                                maxLength={30}
                                autoComplete="off"
                                spellCheck="false"
                                className={`mono${codeStatus === 'taken' || codeStatus === 'invalid' ? ' input-error' : ''}`}
                            />
                            {!isEdit && (
                                <button
                                    type="button"
                                    className="btn btn-outline btn-small"
                                    onClick={handleSuggestAgain}
                                    disabled={suggesting || saving}
                                >
                                    {suggesting ? 'Getting...' : 'Suggest ID'}
                                </button>
                            )}
                        </div>
                        {isEdit && <small className="hint">The product ID cannot be changed after creation.</small>}
                        {codeStatus === 'suggested' && (
                            <small className="hint">Suggested ID. You can type your own instead.</small>
                        )}
                        {codeStatus === 'checking' && <small className="hint">Checking...</small>}
                        {codeStatus === 'available' && <small className="hint hint-ok">This ID is available.</small>}
                        {codeStatus === 'taken' && (
                            <small className="hint hint-error">This ID is already used. Choose another.</small>
                        )}
                        {codeStatus === 'invalid' && (
                            <small className="hint hint-error">
                                Use capital letters, numbers, hyphens and underscores only (2 to 30 characters).
                            </small>
                        )}
                    </div>

                    <div className="field">
                        <label htmlFor="pf-name">Product name *</label>
                        <input
                            id="pf-name"
                            type="text"
                            value={form.name}
                            onChange={(e) => updateField('name', e.target.value)}
                            placeholder="For example: Cotton Round Neck T-Shirt"
                            autoComplete="off"
                        />
                    </div>

                    <div className="field">
                        <label htmlFor="pf-category">Category</label>
                        <input
                            id="pf-category"
                            type="text"
                            list="pf-category-options"
                            value={form.category}
                            onChange={(e) => updateField('category', e.target.value)}
                            placeholder="For example: T-Shirts"
                            autoComplete="off"
                        />
                        <datalist id="pf-category-options">
                            {categorySuggestions.map((category) => (
                                <option key={category} value={category} />
                            ))}
                        </datalist>
                    </div>

                    <div className="field">
                        <label htmlFor="pf-brand">Brand</label>
                        <input
                            id="pf-brand"
                            type="text"
                            value={form.brand}
                            onChange={(e) => updateField('brand', e.target.value)}
                            autoComplete="off"
                        />
                    </div>

                    <div className="field field-wide">
                        <label htmlFor="pf-description">Description</label>
                        <textarea
                            id="pf-description"
                            rows="3"
                            value={form.description}
                            onChange={(e) => updateField('description', e.target.value)}
                            placeholder="Fabric, fit, wash care or anything useful for staff"
                        />
                    </div>
                </div>
            </section>

            {/* ---- Prices ---- */}
            <section className="form-section">
                <h3>Pricing</h3>

                <div className="form-grid">
                    <div className="field">
                        <label htmlFor="pf-price">Selling price (₹) *</label>
                        <input
                            id="pf-price"
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="0.01"
                            value={form.base_price}
                            onChange={(e) => updateField('base_price', e.target.value)}
                            placeholder="0.00"
                        />
                        <small className="hint">
                            Used for every variant unless a variant has its own price below.
                        </small>
                    </div>

                    {isOwner && (
                        <div className="field">
                            <label htmlFor="pf-cost">Cost price (₹)</label>
                            <input
                                id="pf-cost"
                                type="number"
                                inputMode="decimal"
                                min="0"
                                step="0.01"
                                value={form.cost_price}
                                onChange={(e) => updateField('cost_price', e.target.value)}
                                placeholder="0.00"
                            />
                            <small className="hint">Only the owner can see and change the cost price.</small>
                        </div>
                    )}

                    <div className="field">
                        <label htmlFor="pf-gst">GST rate (%)</label>
                        <input
                            id="pf-gst"
                            type="number"
                            inputMode="decimal"
                            min="0"
                            max="40"
                            step="0.01"
                            value={form.gst_rate}
                            onChange={(e) => updateField('gst_rate', e.target.value)}
                        />
                        <small className="hint">Used only when GST billing is turned on in Settings.</small>
                    </div>

                    <div className="field">
                        <label htmlFor="pf-hsn">HSN code</label>
                        <input
                            id="pf-hsn"
                            type="text"
                            value={form.hsn_code}
                            onChange={(e) => updateField('hsn_code', e.target.value)}
                            autoComplete="off"
                        />
                    </div>
                </div>

                <label className="checkbox-row">
                    <input
                        type="checkbox"
                        checked={form.is_active}
                        onChange={(e) => updateField('is_active', e.target.checked)}
                    />
                    <span>
                        Product is active (available for sale). Untick to hide it from billing without deleting it.
                    </span>
                </label>
            </section>

            {/* ---- Variants ---- */}
            <section className="form-section">
                <h3>Sizes and colours</h3>
                <p className="section-note">
                    Every size and colour is its own variant with its own SKU and stock.
                    {isEdit
                        ? ' SKU and stock cannot be changed here. Use the Stock page to adjust stock, or untick Active to retire a variant.'
                        : ' Stock entered here is the opening stock. Later changes are made on the Stock page.'}
                </p>

                <div className="quick-add">
                    <div className="quick-add-fields">
                        <div className="field">
                            <label htmlFor="pf-quick-sizes">Quick add: sizes</label>
                            <input
                                id="pf-quick-sizes"
                                type="text"
                                value={quickSizes}
                                onChange={(e) => setQuickSizes(e.target.value)}
                                placeholder="S, M, L, XL"
                                autoComplete="off"
                            />
                        </div>
                        <div className="field">
                            <label htmlFor="pf-quick-colour">Colour</label>
                            <input
                                id="pf-quick-colour"
                                type="text"
                                value={quickColour}
                                onChange={(e) => setQuickColour(e.target.value)}
                                placeholder="Blue"
                                autoComplete="off"
                            />
                        </div>
                    </div>
                    <button type="button" className="btn btn-outline" onClick={handleQuickAdd}>
                        Add these sizes
                    </button>
                </div>
                {quickMessage && <p className="section-note">{quickMessage}</p>}

                <div className="variant-table-wrap">
                    <table className="variant-table">
                        <thead>
                            <tr>
                                <th>SKU</th>
                                <th>Size</th>
                                <th>Colour</th>
                                <th>Own price (₹)</th>
                                <th>{isEdit ? 'Stock' : 'Opening stock'}</th>
                                <th>Low stock at</th>
                                <th>Active</th>
                                <th>
                                    <span className="sr-only">Remove</span>
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {form.variants.length === 0 && (
                                <tr>
                                    <td colSpan="8" className="variant-empty">
                                        No variants yet. Use Quick add above or the Add variant button.
                                    </td>
                                </tr>
                            )}

                            {form.variants.map((variant, index) => {
                                const sku = normalizeCode(variant.sku)
                                const info = skuInfo[variant._key]
                                const skuTaken = !variant.id && info && info.sku === sku && !info.free
                                const skuDuplicate = duplicateSkus.has(sku)
                                const label = `Variant ${index + 1}`

                                return (
                                    <tr key={variant._key || variant.id}>
                                        <td>
                                            <input
                                                type="text"
                                                className={`cell-input mono${skuTaken || skuDuplicate ? ' input-error' : ''}`}
                                                value={variant.sku}
                                                onChange={(e) => handleSkuChange(index, e.target.value)}
                                                onBlur={() => handleSkuBlur(variant)}
                                                readOnly={Boolean(variant.id)}
                                                maxLength={40}
                                                autoComplete="off"
                                                spellCheck="false"
                                                aria-label={`${label} SKU`}
                                            />
                                            {skuTaken && <div className="cell-hint hint-error">SKU already used</div>}
                                            {skuDuplicate && <div className="cell-hint hint-error">Used twice here</div>}
                                        </td>
                                        <td>
                                            <input
                                                type="text"
                                                className="cell-input cell-small"
                                                value={variant.size}
                                                onChange={(e) => updateVariant(index, { size: e.target.value })}
                                                placeholder="M"
                                                autoComplete="off"
                                                aria-label={`${label} size`}
                                            />
                                        </td>
                                        <td>
                                            <input
                                                type="text"
                                                className="cell-input"
                                                value={variant.colour}
                                                onChange={(e) => updateVariant(index, { colour: e.target.value })}
                                                placeholder="Blue"
                                                autoComplete="off"
                                                aria-label={`${label} colour`}
                                            />
                                        </td>
                                        <td>
                                            <input
                                                type="number"
                                                inputMode="decimal"
                                                min="0"
                                                step="0.01"
                                                className="cell-input cell-small"
                                                value={variant.selling_price}
                                                onChange={(e) => updateVariant(index, { selling_price: e.target.value })}
                                                placeholder={form.base_price || 'Same'}
                                                aria-label={`${label} own price`}
                                            />
                                        </td>
                                        <td>
                                            {variant.id ? (
                                                <span className="stock-readonly" title="Change stock on the Stock page">
                                                    {variant.stock_qty}
                                                </span>
                                            ) : (
                                                <input
                                                    type="number"
                                                    inputMode="numeric"
                                                    min="0"
                                                    step="1"
                                                    className="cell-input cell-small"
                                                    value={variant.stock_qty}
                                                    onChange={(e) => updateVariant(index, { stock_qty: e.target.value })}
                                                    aria-label={`${label} opening stock`}
                                                />
                                            )}
                                        </td>
                                        <td>
                                            <input
                                                type="number"
                                                inputMode="numeric"
                                                min="0"
                                                step="1"
                                                className="cell-input cell-small"
                                                value={variant.low_stock_level}
                                                onChange={(e) => updateVariant(index, { low_stock_level: e.target.value })}
                                                aria-label={`${label} low stock level`}
                                            />
                                        </td>
                                        <td className="cell-center">
                                            <input
                                                type="checkbox"
                                                checked={variant.is_active}
                                                onChange={(e) => updateVariant(index, { is_active: e.target.checked })}
                                                aria-label={`${label} active`}
                                            />
                                        </td>
                                        <td className="cell-center">
                                            {!variant.id && (
                                                <button
                                                    type="button"
                                                    className="link-danger"
                                                    onClick={() => removeVariant(index)}
                                                    aria-label={`Remove ${label}`}
                                                >
                                                    Remove
                                                </button>
                                            )}
                                        </td>
                                    </tr>
                                )
                            })}
                        </tbody>
                    </table>
                </div>

                <button type="button" className="btn btn-outline btn-small" onClick={addVariant}>
                    + Add variant
                </button>
            </section>

            {/* ---- Errors and buttons ---- */}
            {errors.length > 0 && (
                <div className="alert alert-error" role="alert" ref={errorRef}>
                    {errors.length === 1 ? (
                        errors[0]
                    ) : (
                        <>
                            <strong>Please fix these problems:</strong>
                            <ul className="error-list">
                                {errors.map((message) => (
                                    <li key={message}>{message}</li>
                                ))}
                            </ul>
                        </>
                    )}
                </div>
            )}

            <div className="form-actions">
                <button type="button" className="btn btn-outline" onClick={onCancel} disabled={saving}>
                    Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                    {saving ? (
                        <>
                            <span className="spinner" aria-hidden="true" />
                            Saving...
                        </>
                    ) : isEdit ? (
                        'Save changes'
                    ) : (
                        'Save product'
                    )}
                </button>
            </div>
        </form>
    )
}