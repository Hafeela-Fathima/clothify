import { supabase } from '../supabase'

/* =====================================================================
   Clothify - Stock service
   All Supabase calls for stock levels, low-stock alerts and stock history.

   Functions that talk to the database THROW an Error with a friendly,
   ready-to-show message. In a page, use:

     try { ... } catch (error) { setMessage(error.message) }

   Stock can only be changed through addStock(), removeStock() and
   setStockCount(). They call the database functions adjust_stock and
   set_stock_count, which record every change in stock_movements.
   ===================================================================== */

const PAGE_SIZE = 1000 // Supabase returns at most 1,000 rows per request
const MAX_QUANTITY = 1000000 // same limit as the database
const MAX_REASON_LENGTH = 200 // app rule, keeps the history tidy
const MAX_REFERENCE_LENGTH = 100 // app rule

/* ---------------------------------------------------------------------
   Labels and suggested reasons (for the screens)
   --------------------------------------------------------------------- */

export const MOVEMENT_LABELS = {
    opening_stock: 'Opening stock',
    stock_in: 'Stock added',
    stock_out: 'Stock removed',
    damage: 'Damaged / lost',
    adjustment: 'Stock count correction',
    sale: 'Sale',
    sale_return: 'Sale return',
}

// Quick-pick reasons. The reason is still free text, so people can type their own.
export const STOCK_IN_REASONS = ['Stock received from supplier', 'Transfer in', 'Other']
export const STOCK_OUT_REASONS = ['Returned to supplier', 'Transfer out', 'Sample or gift', 'Other']
export const DAMAGE_REASONS = ['Damaged', 'Lost or stolen', 'Unsellable', 'Other']
export const COUNT_REASONS = ['Physical stock count', 'Counting mistake corrected', 'Other']

/* ---------------------------------------------------------------------
   Small helpers
   --------------------------------------------------------------------- */

function text(value) {
    return String(value ?? '').trim()
}

// 'out_of_stock' when 0, 'low' when at or below the low-stock level, otherwise 'ok'.
// This is the same rule the low_stock_variants view uses.
export function getStockStatus(stockQty, lowStockLevel) {
    if (stockQty === 0) return 'out_of_stock'
    if (stockQty <= lowStockLevel) return 'low'
    return 'ok'
}

const SIZE_ORDER = [
    'XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', 'XXXL', '3XL', '4XL', '5XL',
    'FREE', 'FREE SIZE', 'ONE SIZE',
]

function compareSizes(a, b) {
    const x = text(a).toUpperCase()
    const y = text(b).toUpperCase()
    const xi = SIZE_ORDER.indexOf(x)
    const yi = SIZE_ORDER.indexOf(y)

    if (xi !== -1 && yi !== -1) return xi - yi
    if (xi !== -1) return -1
    if (yi !== -1) return 1

    const xn = Number(x)
    const yn = Number(y)
    if (!Number.isNaN(xn) && !Number.isNaN(yn)) return xn - yn

    return x.localeCompare(y)
}

function compareStockItems(a, b) {
    return (
        a.product_name.localeCompare(b.product_name) ||
        compareSizes(a.size, b.size) ||
        a.colour.localeCompare(b.colour)
    )
}

// Supabase returns an embedded row as an object (or sometimes a one-item list).
function firstOf(value) {
    return Array.isArray(value) ? value[0] : value
}

/* ---------------------------------------------------------------------
   Friendly error messages
   --------------------------------------------------------------------- */

function friendlyStockError(error) {
    const message = error?.message || ''
    const lower = message.toLowerCase()
    const code = error?.code || ''

    if (lower.includes('failed to fetch') || lower.includes('network')) {
        return 'Cannot reach the server. Please check your internet connection.'
    }

    // The database functions are missing: the migration has not been run.
    if (code === 'PGRST202') {
        return 'The stock functions are missing in the database. Please run supabase/03_stock_upgrade.sql first.'
    }
    if (code === 'PGRST205' || code === '42P01') {
        return 'A stock table or view is missing in the database. Please run supabase/03_stock_upgrade.sql first.'
    }
    if (code === 'PGRST103') return 'That page of results does not exist.'

    if (code === '23514') {
        if (message.includes('stock_movements_quantity_range')) {
            return 'That quantity is too large. The most you can change at once is 1,000,000.'
        }
        return 'That stock change is not allowed. Please check the numbers.'
    }

    if (code === '22003') return 'One of the numbers is too large.'
    if (code === '22P02') return 'One of the numbers is not valid.'
    if (code === '42501') return 'You do not have permission to view or change stock.'

    // Messages we wrote ourselves inside the database functions and triggers,
    // for example "Not enough stock. Available: 3, requested reduction: 5".
    if (code === 'P0001') return message

    return 'Something went wrong. Please try again.'
}

function fail(error) {
    console.error('[stockService]', error)
    const friendly = new Error(friendlyStockError(error))
    friendly.original = error
    throw friendly
}

function invalid(message) {
    const error = new Error(message)
    error.validationErrors = [message]
    throw error
}

// Loads every row of a query, 1,000 at a time.
// makeQuery must return a NEW query each time and include a stable order.
async function fetchAllRows(makeQuery) {
    const rows = []

    for (let from = 0; ; from += PAGE_SIZE) {
        const { data, error } = await makeQuery().range(from, from + PAGE_SIZE - 1)
        if (error) fail(error)

        rows.push(...(data ?? []))
        if (!data || data.length < PAGE_SIZE) break
    }

    return rows
}

/* ---------------------------------------------------------------------
   Stock levels (every variant)
   --------------------------------------------------------------------- */

const STOCK_SELECT = `
  id, product_id, sku, size, colour, stock_qty, low_stock_level, is_active,
  products ( product_code, name, category, brand, is_active )
`

function normalizeStockRow(row) {
    const product = firstOf(row.products) ?? {}
    const stockQty = Number(row.stock_qty)
    const lowStockLevel = Number(row.low_stock_level)
    const productActive = product.is_active ?? true

    return {
        variant_id: row.id,
        product_id: row.product_id,
        product_code: product.product_code ?? '',
        product_name: product.name ?? '',
        category: product.category ?? '',
        brand: product.brand ?? '',
        sku: row.sku,
        size: row.size,
        colour: row.colour,
        stock_qty: stockQty,
        low_stock_level: lowStockLevel,
        variant_active: row.is_active,
        product_active: productActive,
        is_active: row.is_active && productActive, // false if the variant OR its product is inactive
        stock_status: getStockStatus(stockQty, lowStockLevel),
    }
}

// Loads the stock of every variant, sorted by product name, then size, then colour.
export async function listStock() {
    const rows = await fetchAllRows(() =>
        supabase.from('product_variants').select(STOCK_SELECT).order('id')
    )

    return rows.map(normalizeStockRow).sort(compareStockItems)
}

// Loads the stock of ONE variant (for example to refresh it after a change).
export async function getStockItem(variantId) {
    const { data, error } = await supabase
        .from('product_variants')
        .select(STOCK_SELECT)
        .eq('id', variantId)
        .maybeSingle()

    if (error) fail(error)
    if (!data) throw new Error('This variant could not be found.')
    return normalizeStockRow(data)
}

// Search and filter on the stock already loaded (instant, no extra request).
//   status: 'all' | 'low' (low or out of stock) | 'out' | 'ok'
//   includeInactive: also show inactive variants and variants of inactive products
export function filterStock(items, { search = '', status = 'all', includeInactive = false } = {}) {
    const words = String(search).toLowerCase().split(/\s+/).filter(Boolean)

    return items.filter((item) => {
        if (!includeInactive && !item.is_active) return false

        if (status === 'low' && item.stock_status === 'ok') return false
        if (status === 'out' && item.stock_status !== 'out_of_stock') return false
        if (status === 'ok' && item.stock_status !== 'ok') return false

        if (words.length === 0) return true

        const haystack = [
            item.product_code,
            item.product_name,
            item.category,
            item.brand,
            item.sku,
            item.size,
            item.colour,
        ]
            .join(' ')
            .toLowerCase()

        return words.every((word) => haystack.includes(word))
    })
}

// Totals for the summary cards. Only active variants of active products are counted.
export function summarizeStock(items) {
    const active = items.filter((item) => item.is_active)

    return {
        variantCount: active.length,
        totalUnits: active.reduce((sum, item) => sum + item.stock_qty, 0),
        lowCount: active.filter((item) => item.stock_status === 'low').length,
        outCount: active.filter((item) => item.stock_status === 'out_of_stock').length,
    }
}

/* ---------------------------------------------------------------------
   Low-stock alerts (owner only, from the low_stock_variants view)
   --------------------------------------------------------------------- */

// Variants at or below their low-stock level. Out-of-stock items come first.
export async function listLowStock() {
    const rows = await fetchAllRows(() =>
        supabase
            .from('low_stock_variants')
            .select(
                'variant_id, product_id, product_code, product_name, category, sku, size, colour, stock_qty, low_stock_level, stock_status'
            )
            .order('stock_qty', { ascending: true })
            .order('variant_id')
    )

    return rows
        .map((row) => ({
            ...row,
            category: row.category ?? '',
            stock_qty: Number(row.stock_qty),
            low_stock_level: Number(row.low_stock_level),
        }))
        .sort(
            (a, b) =>
                a.stock_qty - b.stock_qty ||
                a.product_name.localeCompare(b.product_name) ||
                compareSizes(a.size, b.size) ||
                a.colour.localeCompare(b.colour)
        )
}

// Just the counts, for a badge on the dashboard: { total, outOfStock, low }
export async function getLowStockSummary() {
    const [all, out] = await Promise.all([
        supabase.from('low_stock_variants').select('variant_id', { count: 'exact', head: true }),
        supabase
            .from('low_stock_variants')
            .select('variant_id', { count: 'exact', head: true })
            .eq('stock_status', 'out_of_stock'),
    ])

    if (all.error) fail(all.error)
    if (out.error) fail(out.error)

    const total = all.count ?? 0
    const outOfStock = out.count ?? 0
    return { total, outOfStock, low: total - outOfStock }
}

/* ---------------------------------------------------------------------
   Stock history (owner only, from stock_movements)
   --------------------------------------------------------------------- */

const MOVEMENT_SELECT = `
  id, variant_id, movement_type, quantity_change, quantity_before, quantity_after,
  reason, reference, created_by, created_by_name, created_at,
  product_variants ( sku, size, colour, products ( product_code, name ) )
`

function normalizeMovement(row) {
    const variant = firstOf(row.product_variants) ?? {}
    const product = firstOf(variant.products) ?? {}

    return {
        id: row.id,
        variant_id: row.variant_id,
        movement_type: row.movement_type,
        type_label: MOVEMENT_LABELS[row.movement_type] ?? row.movement_type,
        quantity_change: Number(row.quantity_change),
        quantity_before: Number(row.quantity_before),
        quantity_after: Number(row.quantity_after),
        reason: row.reason ?? '',
        reference: row.reference ?? '',
        created_by: row.created_by,
        created_by_name: row.created_by_name ?? '',
        created_at: row.created_at,
        sku: variant.sku ?? '',
        size: variant.size ?? '',
        colour: variant.colour ?? '',
        product_code: product.product_code ?? '',
        product_name: product.name ?? '',
    }
}

function startOfDayIso(dateString) {
    const date = new Date(`${dateString}T00:00:00`)
    return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function endOfDayIso(dateString) {
    const date = new Date(`${dateString}T23:59:59.999`)
    return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

// Loads one page of stock history, newest first.
//   variantId     only this variant (optional)
//   movementType  only this type, for example 'stock_in' (optional)
//   fromDate, toDate  'YYYY-MM-DD' strings from a date input (optional)
// Returns { movements, total, page, pageSize }
export async function listMovements({
    variantId = null,
    movementType = '',
    fromDate = '',
    toDate = '',
    page = 1,
    pageSize = 50,
} = {}) {
    let query = supabase.from('stock_movements').select(MOVEMENT_SELECT, { count: 'exact' })

    if (variantId) query = query.eq('variant_id', variantId)
    if (movementType && MOVEMENT_LABELS[movementType]) {
        query = query.eq('movement_type', movementType)
    }

    const from = fromDate ? startOfDayIso(fromDate) : null
    const to = toDate ? endOfDayIso(toDate) : null
    if (from) query = query.gte('created_at', from)
    if (to) query = query.lte('created_at', to)

    const safePage = Math.max(1, Math.floor(Number(page)) || 1)
    const safeSize = Math.min(200, Math.max(1, Math.floor(Number(pageSize)) || 50))
    const start = (safePage - 1) * safeSize

    const { data, error, count } = await query
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(start, start + safeSize - 1)

    if (error) fail(error)

    return {
        movements: (data ?? []).map(normalizeMovement),
        total: count ?? 0,
        page: safePage,
        pageSize: safeSize,
    }
}

/* ---------------------------------------------------------------------
   Changing stock (owner only)

   Each function returns the database result:
     { changed, movement_id, variant_id, quantity_change,
       quantity_before, quantity_after }
   --------------------------------------------------------------------- */

function checkVariantId(variantId) {
    if (!variantId) invalid('Please choose a variant.')
}

function checkQuantity(quantity) {
    const number = Number(quantity)
    if (
        String(quantity ?? '').trim() === '' ||
        !Number.isInteger(number) ||
        number < 1 ||
        number > MAX_QUANTITY
    ) {
        invalid('Quantity must be a whole number from 1 to 1,000,000.')
    }
    return number
}

function checkReason(reason) {
    const clean = text(reason)
    if (!clean) invalid('Please give a reason for this stock change.')
    if (clean.length > MAX_REASON_LENGTH) {
        invalid(`The reason is too long (maximum ${MAX_REASON_LENGTH} characters).`)
    }
    return clean
}

function checkReference(reference) {
    const clean = text(reference)
    if (clean.length > MAX_REFERENCE_LENGTH) {
        invalid(`The reference is too long (maximum ${MAX_REFERENCE_LENGTH} characters).`)
    }
    return clean
}

// Calls the adjust_stock database function.
async function callAdjustStock({ variantId, movementType, quantity, reason, reference }) {
    checkVariantId(variantId)
    const cleanQuantity = checkQuantity(quantity)
    const cleanReason = checkReason(reason)
    const cleanReference = checkReference(reference)

    const { data, error } = await supabase.rpc('adjust_stock', {
        p_variant_id: variantId,
        p_movement_type: movementType,
        p_quantity: cleanQuantity,
        p_reason: cleanReason,
        p_reference: cleanReference,
    })

    if (error) fail(error)
    return data
}

// Adds stock (for example stock received from a supplier).
export function addStock({ variantId, quantity, reason, reference = '' }) {
    return callAdjustStock({ variantId, movementType: 'stock_in', quantity, reason, reference })
}

// Removes stock. Set damaged: true for damaged, lost or written-off items.
// The database refuses to take stock below zero.
export function removeStock({ variantId, quantity, reason, reference = '', damaged = false }) {
    return callAdjustStock({
        variantId,
        movementType: damaged ? 'damage' : 'stock_out',
        quantity,
        reason,
        reference,
    })
}

// Sets stock to a physical count. The database works out the difference
// and records it as a "Stock count correction".
// If the count already matches, nothing is recorded and the result has changed: false.
export async function setStockCount({ variantId, countedQty, reason, reference = '' }) {
    checkVariantId(variantId)

    const counted = Number(countedQty)
    if (
        String(countedQty ?? '').trim() === '' ||
        !Number.isInteger(counted) ||
        counted < 0 ||
        counted > MAX_QUANTITY
    ) {
        invalid('The counted quantity must be a whole number from 0 to 1,000,000.')
    }

    const cleanReason = checkReason(reason)
    const cleanReference = checkReference(reference)

    const { data, error } = await supabase.rpc('set_stock_count', {
        p_variant_id: variantId,
        p_counted_qty: counted,
        p_reason: cleanReason,
        p_reference: cleanReference,
    })

    if (error) fail(error)
    return data
}