import { useCallback, useEffect, useMemo, useState } from 'react'
import ProductForm from '../components/ProductForm'
import { filterProducts, listProducts, setProductActive } from '../services/productService'

/* =====================================================================
   Products page (owner only)
   - Product list with search and an Active / Inactive / All filter
   - "Add product" and "Edit" open the ProductForm in place of the list
   - Products are never deleted, only marked inactive
   ===================================================================== */

const rupee = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })

const STATUS_TABS = [
    { value: 'active', label: 'Active' },
    { value: 'inactive', label: 'Inactive' },
    { value: 'all', label: 'All' },
]

export default function Products() {
    const [products, setProducts] = useState([])
    const [loading, setLoading] = useState(true)
    const [loadError, setLoadError] = useState('')

    const [search, setSearch] = useState('')
    const [status, setStatus] = useState('active')

    const [mode, setMode] = useState({ type: 'list' }) // { type: 'list' } or { type: 'form', productId }
    const [notice, setNotice] = useState('')
    const [actionError, setActionError] = useState('')
    const [busyId, setBusyId] = useState(null)

    /* ---------- Loading ---------- */
    const loadProducts = useCallback(async () => {
        try {
            const data = await listProducts()
            setProducts(data)
            setLoadError('')
        } catch (error) {
            setLoadError(error.message)
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => {
        loadProducts()
    }, [loadProducts])

    // Hide the green "saved" message after a few seconds
    useEffect(() => {
        if (!notice) return
        const timer = setTimeout(() => setNotice(''), 4000)
        return () => clearTimeout(timer)
    }, [notice])

    /* ---------- Derived values ---------- */
    const visibleProducts = useMemo(
        () => filterProducts(products, { search, status }),
        [products, search, status]
    )

    const counts = useMemo(() => {
        const active = products.filter((product) => product.is_active).length
        return { active, inactive: products.length - active, all: products.length }
    }, [products])

    const categories = useMemo(() => {
        const unique = new Set(
            products.map((product) => (product.category || '').trim()).filter(Boolean)
        )
        return [...unique].sort((a, b) => a.localeCompare(b))
    }, [products])

    /* ---------- Actions ---------- */
    function openAddForm() {
        setNotice('')
        setActionError('')
        setMode({ type: 'form', productId: null })
        window.scrollTo(0, 0)
    }

    function openEditForm(productId) {
        setNotice('')
        setActionError('')
        setMode({ type: 'form', productId })
        window.scrollTo(0, 0)
    }

    function closeForm() {
        setMode({ type: 'list' })
        window.scrollTo(0, 0)
    }

    async function handleSaved() {
        const wasEdit = Boolean(mode.productId)
        setNotice(wasEdit ? 'Product updated.' : 'Product added.')
        setMode({ type: 'list' })
        window.scrollTo(0, 0)
        await loadProducts()
    }

    async function handleToggleActive(product) {
        if (product.is_active) {
            const confirmed = window.confirm(
                `Mark "${product.name}" as inactive?\n\nIt will be hidden from billing. Its stock and sales history stay safe, and you can activate it again any time.`
            )
            if (!confirmed) return
        }

        setActionError('')
        setBusyId(product.id)
        try {
            await setProductActive(product.id, !product.is_active)
            setNotice(product.is_active ? 'Product marked as inactive.' : 'Product is active again.')
            await loadProducts()
        } catch (error) {
            setActionError(error.message)
        } finally {
            setBusyId(null)
        }
    }

    function handleRetry() {
        setLoading(true)
        setLoadError('')
        loadProducts()
    }

    /* ---------- Add / Edit screen ---------- */
    if (mode.type === 'form') {
        return (
            <div>
                <div className="page-header">
                    <button type="button" className="back-link" onClick={closeForm}>
                        &larr; Back to products
                    </button>
                    <h1>{mode.productId ? 'Edit product' : 'Add product'}</h1>
                    <p>
                        {mode.productId
                            ? 'Update the details, prices and variants of this product.'
                            : 'Enter the product details, then add its sizes and colours.'}
                    </p>
                </div>

                <div className="form-card">
                    <ProductForm
                        key={mode.productId ?? 'new'}
                        productId={mode.productId}
                        categorySuggestions={categories}
                        onSaved={handleSaved}
                        onCancel={closeForm}
                    />
                </div>
            </div>
        )
    }

    /* ---------- Product list ---------- */
    const hasFilters = search.trim() !== '' || status !== 'all'

    return (
        <div>
            <div className="page-header page-header-row">
                <div>
                    <h1>Products</h1>
                    <p>Add and edit products, sizes, colours and SKUs.</p>
                </div>
                <button type="button" className="btn btn-primary" onClick={openAddForm}>
                    + Add product
                </button>
            </div>

            {notice && (
                <div className="alert alert-success" role="status">
                    {notice}
                </div>
            )}

            {actionError && (
                <div className="alert alert-error" role="alert">
                    {actionError}
                </div>
            )}

            {loading ? (
                <div className="state-card" role="status">
                    <span className="spinner spinner-dark" />
                    <p>Loading products...</p>
                </div>
            ) : loadError && products.length === 0 ? (
                <div className="state-card">
                    <div className="alert alert-error" role="alert">
                        {loadError}
                    </div>
                    <button type="button" className="btn btn-outline" onClick={handleRetry}>
                        Try again
                    </button>
                </div>
            ) : products.length === 0 ? (
                <div className="state-card">
                    <h2>No products yet</h2>
                    <p>Add your first product to start building your stock and billing.</p>
                    <button type="button" className="btn btn-primary" onClick={openAddForm}>
                        + Add your first product
                    </button>
                </div>
            ) : (
                <>
                    {loadError && (
                        <div className="alert alert-error" role="alert">
                            {loadError} The list below may be out of date.{' '}
                            <button type="button" className="link-button" onClick={handleRetry}>
                                Refresh
                            </button>
                        </div>
                    )}

                    <div className="toolbar">
                        <div className="search-box">
                            <input
                                type="search"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Search by name, product ID or SKU"
                                aria-label="Search products"
                                autoComplete="off"
                            />
                            {search && (
                                <button type="button" className="link-button" onClick={() => setSearch('')}>
                                    Clear
                                </button>
                            )}
                        </div>

                        <div className="segmented" role="group" aria-label="Filter by status">
                            {STATUS_TABS.map((tab) => (
                                <button
                                    key={tab.value}
                                    type="button"
                                    className={status === tab.value ? 'segment segment-active' : 'segment'}
                                    onClick={() => setStatus(tab.value)}
                                    aria-pressed={status === tab.value}
                                >
                                    {tab.label} <span className="segment-count">{counts[tab.value]}</span>
                                </button>
                            ))}
                        </div>
                    </div>

                    {visibleProducts.length === 0 ? (
                        <div className="state-card">
                            <h2>No products found</h2>
                            <p>
                                {search.trim()
                                    ? `Nothing matches "${search.trim()}"${status === 'all' ? '' : ` in the ${status} list`}.`
                                    : `There are no ${status} products.`}
                            </p>
                            {hasFilters && (
                                <button
                                    type="button"
                                    className="btn btn-outline"
                                    onClick={() => {
                                        setSearch('')
                                        setStatus('all')
                                    }}
                                >
                                    Show all products
                                </button>
                            )}
                        </div>
                    ) : (
                        <>
                            <p className="result-count">
                                Showing {visibleProducts.length} of {products.length}{' '}
                                {products.length === 1 ? 'product' : 'products'}
                            </p>

                            <div className="table-card">
                                <div className="table-scroll">
                                    <table className="data-table products-table">
                                        <thead>
                                            <tr>
                                                <th>Product ID</th>
                                                <th>Product</th>
                                                <th>Category</th>
                                                <th className="num">Price</th>
                                                <th className="num">Total stock</th>
                                                <th>Status</th>
                                                <th>
                                                    <span className="sr-only">Actions</span>
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {visibleProducts.map((product) => {
                                                const pricesDiffer = product.variants.some(
                                                    (variant) =>
                                                        variant.selling_price !== null &&
                                                        variant.selling_price !== product.base_price
                                                )

                                                return (
                                                    <tr key={product.id} className={product.is_active ? '' : 'row-inactive'}>
                                                        <td data-label="Product ID">
                                                            <span className="mono">{product.product_code}</span>
                                                        </td>

                                                        <td data-label="Product">
                                                            <div className="cell-title">{product.name}</div>
                                                            <div className="cell-sub">
                                                                {product.variant_count}{' '}
                                                                {product.variant_count === 1 ? 'variant' : 'variants'}
                                                                {product.brand ? ` · ${product.brand}` : ''}
                                                            </div>
                                                        </td>

                                                        <td data-label="Category">{product.category || '—'}</td>

                                                        <td data-label="Price" className="num">
                                                            <div>{rupee.format(product.base_price)}</div>
                                                            {pricesDiffer && <div className="cell-sub">Some variants differ</div>}
                                                        </td>

                                                        <td data-label="Total stock" className="num">
                                                            <span className="stock-total">{product.total_stock}</span>
                                                            {product.variant_count === 0 ? (
                                                                <div className="cell-sub">No active variants</div>
                                                            ) : product.total_stock === 0 ? (
                                                                <div>
                                                                    <span className="badge badge-danger">Out of stock</span>
                                                                </div>
                                                            ) : product.low_stock_count > 0 ? (
                                                                <div>
                                                                    <span className="badge badge-warn">
                                                                        {product.low_stock_count} low
                                                                    </span>
                                                                </div>
                                                            ) : null}
                                                        </td>

                                                        <td data-label="Status">
                                                            <span
                                                                className={
                                                                    product.is_active ? 'badge badge-ok' : 'badge badge-muted'
                                                                }
                                                            >
                                                                {product.is_active ? 'Active' : 'Inactive'}
                                                            </span>
                                                        </td>

                                                        <td data-label="Actions" className="row-actions">
                                                            <button
                                                                type="button"
                                                                className="btn btn-outline btn-small"
                                                                onClick={() => openEditForm(product.id)}
                                                                disabled={busyId === product.id}
                                                            >
                                                                Edit
                                                            </button>
                                                            <button
                                                                type="button"
                                                                className="btn btn-outline btn-small"
                                                                onClick={() => handleToggleActive(product)}
                                                                disabled={busyId === product.id}
                                                            >
                                                                {busyId === product.id
                                                                    ? 'Please wait...'
                                                                    : product.is_active
                                                                        ? 'Make inactive'
                                                                        : 'Make active'}
                                                            </button>
                                                        </td>
                                                    </tr>
                                                )
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </>
                    )}
                </>
            )}
        </div>
    )
}