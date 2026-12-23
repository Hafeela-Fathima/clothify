
-- =====================================================================
-- Clothify - Exchange Details and History Security
-- File: supabase/07_exchange_details_security.sql
--
-- Access:
--   Owner: all exchanges
--   Active cashier:
--     - exchanges they created
--     - exchanges linked to their own original bills
--
-- Does NOT change sales, returns, payments or Cash Refund RLS.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Secure Exchange Details
-- ---------------------------------------------------------------------

create or replace function public.get_exchange_details(
  p_return_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  v_exchange public.sale_exchanges%rowtype;
  v_return public.sale_returns%rowtype;
  v_original_created_by uuid;
  v_return_result jsonb;
  v_replacement_result jsonb;
  v_items jsonb;
  v_payments jsonb;
  v_store_credit_issued numeric;
begin
  if auth.uid() is null or not public.is_staff() then
    raise exception 'Access denied';
  end if;

  select e.*
  into v_exchange
  from public.sale_exchanges e
  where e.return_id = p_return_id;

  if not found then
    raise exception 'Exchange not found';
  end if;

  select r.*
  into v_return
  from public.sale_returns r
  where r.id = p_return_id;

  if not found then
    raise exception 'Return not found';
  end if;

  select s.created_by
  into v_original_created_by
  from public.sales s
  where s.id = v_exchange.original_sale_id;

  if not public.is_owner()
     and v_exchange.created_by <> auth.uid()
     and v_original_created_by <> auth.uid()
  then
    raise exception 'Access denied';
  end if;

  -- Existing trusted result functions.
  v_return_result := public.return_result(p_return_id);

  v_replacement_result :=
    public.sale_result(v_exchange.replacement_sale_id);

  if v_return_result is null or v_replacement_result is null then
    raise exception 'Exchange details unavailable';
  end if;

  -- Returned products.
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', ri.id,
        'sale_item_id', ri.sale_item_id,
        'product_name', ri.product_name,
        'sku', ri.sku,
        'size', ri.size,
        'colour', ri.colour,
        'hsn_code', ri.hsn_code,
        'gst_rate', ri.gst_rate,
        'quantity', ri.quantity,
        'restock', ri.restock,
        'taxable_amount', ri.taxable_amount,
        'cgst_amount', ri.cgst_amount,
        'sgst_amount', ri.sgst_amount,
        'igst_amount', ri.igst_amount,
        'line_total', ri.line_total
      )
      order by ri.line_no
    ),
    '[]'::jsonb
  )
  into v_items
  from public.sale_return_items ri
  where ri.return_id = p_return_id;

  -- Replacement bill items.
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', si.id,
        'line_no', si.line_no,
        'product_code', si.product_code,
        'product_name', si.product_name,
        'sku', si.sku,
        'size', si.size,
        'colour', si.colour,
        'quantity', si.quantity,
        'unit_price', si.unit_price,
        'gst_rate', si.gst_rate,
        'taxable_amount', si.taxable_amount,
        'cgst_amount', si.cgst_amount,
        'sgst_amount', si.sgst_amount,
        'igst_amount', si.igst_amount,
        'line_total', si.line_total
      )
      order by si.line_no
    ),
    '[]'::jsonb
  )
  into v_items
  from public.sale_items si
  where si.sale_id = v_exchange.replacement_sale_id;

  -- Replacement bill payments.
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'method', p.method,
        'method_label',
          case lower(p.method)
            when 'cash' then 'Cash'
            when 'upi' then 'UPI'
            when 'card' then 'Card'
            else p.method
          end,
        'amount', p.amount,
        'reference', p.reference,
        'received_at', p.received_at
      )
      order by p.received_at
    ),
    '[]'::jsonb
  )
  into v_payments
  from public.payments p
  where p.sale_id = v_exchange.replacement_sale_id;

  -- Store credit issued against this return.
  select coalesce(sum(t.amount), 0)
  into v_store_credit_issued
  from public.store_credit_transactions t
  where t.return_id = p_return_id
    and t.amount > 0;

  return
    v_return_result
    || jsonb_build_object(
      'total_quantity',
        coalesce((
          select sum(ri.quantity)
          from public.sale_return_items ri
          where ri.return_id = p_return_id
        ), 0),

      'items', (
        select coalesce(
          jsonb_agg(
            jsonb_build_object(
              'id', ri.id,
              'sale_item_id', ri.sale_item_id,
              'product_name', ri.product_name,
              'sku', ri.sku,
              'size', ri.size,
              'colour', ri.colour,
              'hsn_code', ri.hsn_code,
              'gst_rate', ri.gst_rate,
              'quantity', ri.quantity,
              'restock', ri.restock,
              'taxable_amount', ri.taxable_amount,
              'cgst_amount', ri.cgst_amount,
              'sgst_amount', ri.sgst_amount,
              'igst_amount', ri.igst_amount,
              'line_total', ri.line_total
            )
            order by ri.line_no
          ),
          '[]'::jsonb
        )
        from public.sale_return_items ri
        where ri.return_id = p_return_id
      ),

      'refunded_total',
        coalesce((v_return_result ->> 'refund_total')::numeric, 0),

      'store_credit_issued', v_store_credit_issued,

      'exchange', jsonb_build_object(
        'id', v_exchange.id,
        'return_id', v_exchange.return_id,
        'original_sale_id', v_exchange.original_sale_id,
        'replacement_sale_id', v_exchange.replacement_sale_id,
        'replacement_invoice_number',
          v_replacement_result ->> 'invoice_number',
        'credit_used', v_exchange.credit_used
      ),

      'replacement_sale',
        v_replacement_result || jsonb_build_object(
          'items', (
            select coalesce(
              jsonb_agg(
                jsonb_build_object(
                  'id', si.id,
                  'line_no', si.line_no,
                  'product_code', si.product_code,
                  'product_name', si.product_name,
                  'sku', si.sku,
                  'size', si.size,
                  'colour', si.colour,
                  'quantity', si.quantity,
                  'unit_price', si.unit_price,
                  'gst_rate', si.gst_rate,
                  'taxable_amount', si.taxable_amount,
                  'cgst_amount', si.cgst_amount,
                  'sgst_amount', si.sgst_amount,
                  'igst_amount', si.igst_amount,
                  'line_total', si.line_total
                )
                order by si.line_no
              ),
              '[]'::jsonb
            )
            from public.sale_items si
            where si.sale_id = v_exchange.replacement_sale_id
          ),
          'total_quantity', (
            select coalesce(sum(si.quantity), 0)
            from public.sale_items si
            where si.sale_id = v_exchange.replacement_sale_id
          ),
          'payments', v_payments
        )
    );
end;
$function$;


-- ---------------------------------------------------------------------
-- 2. Secure Exchange History
-- ---------------------------------------------------------------------

create or replace function public.list_exchanges_for_staff(
  p_page integer default 1,
  p_page_size integer default 200
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  v_result jsonb;
  v_offset integer;
begin
  if auth.uid() is null or not public.is_staff() then
    raise exception 'Access denied';
  end if;

  if p_page < 1 or p_page_size < 1 or p_page_size > 200 then
    raise exception 'Invalid pagination values';
  end if;

  v_offset := (p_page - 1) * p_page_size;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'return_id', r.id,
        'return_number', r.return_number,
        'return_date', r.return_date,
        'sale_id', r.sale_id,
        'invoice_number', original_sale.invoice_number,
        'total_amount', r.total_amount,
        'created_by', r.created_by,
        'exchange', jsonb_build_object(
          'id', e.id,
          'return_id', e.return_id,
          'original_sale_id', e.original_sale_id,
          'replacement_sale_id', e.replacement_sale_id,
          'replacement_invoice_number', replacement_sale.invoice_number,
          'credit_used', e.credit_used
        )
      )
      order by r.created_at desc
    ),
    '[]'::jsonb
  )
  into v_result
  from (
    select e.*
    from public.sale_exchanges e
    join public.sale_returns r on r.id = e.return_id
    join public.sales original_sale on original_sale.id = e.original_sale_id
    where
      public.is_owner()
      or (
        public.is_staff()
        and (
          e.created_by = auth.uid()
          or original_sale.created_by = auth.uid()
        )
      )
    order by e.created_at desc
    limit p_page_size
    offset v_offset
  ) e
  join public.sale_returns r on r.id = e.return_id
  join public.sales original_sale on original_sale.id = e.original_sale_id
  join public.sales replacement_sale on replacement_sale.id = e.replacement_sale_id;

  return v_result;
end;
$function$;


-- ---------------------------------------------------------------------
-- 3. Restrict function execution
-- ---------------------------------------------------------------------

revoke all on function public.get_exchange_details(uuid) from public;
revoke all on function public.list_exchanges_for_staff(integer, integer) from public;

grant execute on function public.get_exchange_details(uuid)
  to authenticated;

grant execute on function public.list_exchanges_for_staff(integer, integer)
  to authenticated;

commit;
