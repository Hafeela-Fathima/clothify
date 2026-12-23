-- =====================================================================
-- Clothify - cross-cashier Exchange (reviewed version)
--
-- What this migration does (and nothing else):
--   0. Stops, changing nothing, if the live database is not what this file expects.
--   1. Adds create_return_internal(): the body of create_return(), with ONE
--      difference: a flag decides whether the "own bill only" rule applies.
--      Nobody can call it through the API.
--   2. Turns create_return() into a thin wrapper that always applies the
--      "own bill only" rule. Cash Refund behaves exactly as before.
--   3. Replaces create_exchange(): any ACTIVE staff member may exchange any
--      bill. The exchange credit is calculated by the database. The
--      p_exchange_credit value sent by the app is ignored.
--   4. Adds find_sale_for_exchange(): an exact-invoice lookup that returns only
--      what the Exchange screen needs (no payments, no costs, no search list).
--   5. Lets a cashier see the exchanges they created (sale_exchanges_staff_read).
--   6. Sets the execute rights explicitly.
--
-- Not changed: create_sale(), record_refund(), any table, view or other policy.
-- Runs as ONE transaction: any error undoes everything.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. Safety checks (nothing is changed if one of them fails)
-- ---------------------------------------------------------------------
do $$
declare
  v_missing text;
begin
  if to_regprocedure('public.create_exchange(uuid,jsonb,text,jsonb,jsonb,numeric,text,uuid,numeric,text,text,text,text,text,text)') is null then
    raise exception 'Stopped: the live create_exchange() has a different argument list. Nothing was changed.';
  end if;

  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'create_exchange') <> 1 then
    raise exception 'Stopped: create_exchange() exists in more than one version. Nothing was changed.';
  end if;

  if to_regprocedure('public.create_return(uuid,jsonb,text,jsonb,uuid)') is null
     or (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname = 'create_return') <> 1 then
    raise exception 'Stopped: create_return() is missing or exists in more than one version. Nothing was changed.';
  end if;

  if to_regprocedure('public.create_sale(jsonb,jsonb,numeric,text,text,text,text,text,uuid)') is null
     or to_regprocedure('public.exchange_credit_available(uuid)') is null
     or to_regprocedure('public.sale_balance_figures(uuid)') is null
     or to_regprocedure('public.return_result(uuid)') is null
     or to_regprocedure('public.sale_result(uuid)') is null
     or to_regprocedure('public.current_user_display_name()') is null
     or to_regprocedure('public.is_owner()') is null
     or to_regprocedure('public.is_staff()') is null then
    raise exception 'Stopped: one of the functions this migration relies on is missing. Nothing was changed.';
  end if;

  -- The exchange credit is only stored in sale_exchanges.credit_used. The balance
  -- figures must count it, otherwise the same credit could be refunded twice.
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'sale_balance_figures'
      and (p.prosrc ilike '%credit_used%' or p.prosrc ilike '%sale_exchanges%')
  ) then
    raise exception 'Stopped: sale_balance_figures() does not count the exchange credit (sale_exchanges.credit_used). Applying this migration could allow the same credit to be paid out twice. Nothing was changed.';
  end if;

  select string_agg(t.col, ', ') into v_missing
  from unnest(array['id','return_id','original_sale_id','replacement_sale_id','credit_used','client_token','created_by']) as t(col)
  where not exists (
    select 1 from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = 'sale_exchanges' and c.column_name = t.col
  );
  if v_missing is not null then
    raise exception 'Stopped: sale_exchanges is missing the column(s): %. Nothing was changed.', v_missing;
  end if;

  select string_agg(c.column_name, ', ') into v_missing
  from information_schema.columns c
  where c.table_schema = 'public' and c.table_name = 'sale_exchanges'
    and c.is_nullable = 'NO' and c.column_default is null
    and c.is_identity = 'NO' and c.is_generated = 'NEVER'
    and c.column_name not in ('return_id','original_sale_id','replacement_sale_id','credit_used','client_token','created_by');
  if v_missing is not null then
    raise exception 'Stopped: sale_exchanges has required column(s) this migration does not fill: %. Nothing was changed.', v_missing;
  end if;

  select string_agg(t.col, ', ') into v_missing
  from unnest(array['customer_name','customer_phone','transaction_type','amount','return_id','reference','created_by']) as t(col)
  where not exists (
    select 1 from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = 'store_credit_transactions' and c.column_name = t.col
  );
  if v_missing is not null then
    raise exception 'Stopped: store_credit_transactions is missing the column(s): %. Nothing was changed.', v_missing;
  end if;

  select string_agg(c.column_name, ', ') into v_missing
  from information_schema.columns c
  where c.table_schema = 'public' and c.table_name = 'store_credit_transactions'
    and c.is_nullable = 'NO' and c.column_default is null
    and c.is_identity = 'NO' and c.is_generated = 'NEVER'
    and c.column_name not in ('customer_name','customer_phone','transaction_type','amount','return_id','reference','created_by');
  if v_missing is not null then
    raise exception 'Stopped: store_credit_transactions has required column(s) this migration does not fill: %. Nothing was changed.', v_missing;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. Private return function (same logic as create_return)
-- ---------------------------------------------------------------------
create or replace function public.create_return_internal(
  p_sale_id uuid,
  p_items jsonb,
  p_reason text,
  p_refunds jsonb,
  p_client_token uuid,
  p_allow_any_bill boolean
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_is_owner boolean := public.is_owner();
  v_sale public.sales%rowtype;
  v_reason text := left(trim(coalesce(p_reason, '')), 200);
  v_refunds jsonb := coalesce(p_refunds, '[]'::jsonb);

  v_existing uuid;
  v_existing_sale uuid;
  v_existing_by uuid;

  v_bad record;
  v_ref record;
  v_method text;
  v_amount numeric(12,2);
  v_ref_total numeric(12,2) := 0;
  v_fig record;
  v_refund_due_after numeric(12,2);

  v_taxable numeric(12,2);
  v_cgst numeric(12,2);
  v_sgst numeric(12,2);
  v_igst numeric(12,2);
  v_tax numeric(12,2);
  v_total numeric(12,2);

  v_date date := (now() at time zone 'Asia/Kolkata')::date;
  v_fy integer;
  v_series text;
  v_no integer;
  v_number text;
  v_return_id uuid;
begin
  -- Who is calling
  if v_uid is null or not public.is_staff() then
    raise exception 'You must be signed in with an active account to create a return';
  end if;

  -- Basic checks on the request
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Choose at least one item to return';
  end if;
  if jsonb_array_length(p_items) > 100 then
    raise exception 'A return can have at most 100 different items';
  end if;
  if jsonb_typeof(v_refunds) <> 'array' then
    raise exception 'Refunds must be a list';
  end if;
  if jsonb_array_length(v_refunds) > 10 then
    raise exception 'A return can have at most 10 refunds';
  end if;
  if v_reason = '' then
    raise exception 'Please give a reason for the return';
  end if;

  -- Same token twice = same return (protects against double-clicks and retries)
  if p_client_token is not null then
    perform pg_advisory_xact_lock(hashtextextended(p_client_token::text, 0));

    select id, sale_id, created_by into v_existing, v_existing_sale, v_existing_by
    from public.sale_returns
    where client_token = p_client_token;

    if found then
      if v_existing_sale is distinct from p_sale_id
         or (not v_is_owner and v_existing_by is distinct from v_uid) then
        raise exception 'This return token has already been used';
      end if;
      return public.return_result(v_existing) || jsonb_build_object('duplicate', true);
    end if;
  end if;

  -- Lock the bill. Payments, refunds and other returns on this bill now wait for us.
  select * into v_sale from public.sales where id = p_sale_id for update;

  -- Owners can return from any bill. Cashiers only from their own bills,
  -- unless this was called by create_exchange() (p_allow_any_bill = true).
  if not found
     or (not v_is_owner and not p_allow_any_bill and v_sale.created_by is distinct from v_uid) then
    raise exception 'Bill not found';
  end if;

  -- Load the returned items into a temporary table --------------------------------
  drop table if exists pg_temp._return_cart;
  create temp table _return_cart (
    line_no integer not null,
    sale_item_id uuid not null,
    quantity integer not null,
    restock boolean not null default true,
    variant_id uuid,
    product_name text,
    sku text,
    size text,
    colour text,
    hsn_code text,
    gst_rate numeric(5,2) not null default 0,
    sold_qty integer,
    already_returned integer not null default 0,
    s_taxable numeric(12,2) not null default 0,
    s_cgst numeric(12,2) not null default 0,
    s_sgst numeric(12,2) not null default 0,
    s_igst numeric(12,2) not null default 0,
    taxable_amount numeric(12,2) not null default 0,
    cgst_amount numeric(12,2) not null default 0,
    sgst_amount numeric(12,2) not null default 0,
    igst_amount numeric(12,2) not null default 0,
    line_total numeric(12,2) not null default 0
  ) on commit drop;

  if exists (
    select 1 from jsonb_array_elements(p_items) as t(e)
    where nullif(t.e->>'sale_item_id', '') is null
  ) then
    raise exception 'Every returned item needs an item from the bill';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_items) as t(e)
    where nullif(t.e->>'quantity', '') is null
  ) then
    raise exception 'Every returned item needs a quantity';
  end if;

  insert into pg_temp._return_cart (line_no, sale_item_id, quantity, restock)
  select
    t.n::integer,
    (t.e->>'sale_item_id')::uuid,
    (t.e->>'quantity')::integer,
    coalesce((t.e->>'restock')::boolean, true)
  from jsonb_array_elements(p_items) with ordinality as t(e, n);

  if exists (
    select 1 from pg_temp._return_cart c where c.quantity < 1 or c.quantity > 100000
  ) then
    raise exception 'Returned quantities must be whole numbers from 1 to 100000';
  end if;

  if exists (
    select 1 from pg_temp._return_cart c group by c.sale_item_id having count(*) > 1
  ) then
    raise exception 'The same item appears twice in the return. Combine it into one line.';
  end if;

  -- Fill in details from the ORIGINAL bill and what was already returned
  update pg_temp._return_cart c
  set variant_id = si.variant_id,
      product_name = si.product_name,
      sku = si.sku,
      size = si.size,
      colour = si.colour,
      hsn_code = si.hsn_code,
      gst_rate = si.gst_rate,
      sold_qty = si.quantity,
      already_returned = coalesce((
        select sum(ri.quantity) from public.sale_return_items ri where ri.sale_item_id = si.id
      ), 0),
      s_taxable = si.taxable_amount,
      s_cgst = si.cgst_amount,
      s_sgst = si.sgst_amount,
      s_igst = si.igst_amount
  from public.sale_items si
  where si.id = c.sale_item_id
    and si.sale_id = p_sale_id;

  if exists (select 1 from pg_temp._return_cart c where c.variant_id is null) then
    raise exception 'One of the items is not on this bill';
  end if;

  select c.* into v_bad
  from pg_temp._return_cart c
  where c.quantity > c.sold_qty - c.already_returned
  order by c.line_no
  limit 1;
  if found then
    raise exception 'Cannot return % of % (%): only % left to return',
      v_bad.quantity, v_bad.product_name, v_bad.sku, v_bad.sold_qty - v_bad.already_returned;
  end if;

  -- Value of the returned goods, worked out from the saved bill.
  -- Each part (taxable, CGST, SGST, IGST) is worked out as "share returned so far"
  -- minus "share returned before", so all returns of an item add up to exactly
  -- the original line amount, to the paisa.
  update pg_temp._return_cart c
  set taxable_amount =
        round(c.s_taxable * (c.already_returned + c.quantity) / c.sold_qty, 2)
        - round(c.s_taxable * c.already_returned / c.sold_qty, 2),
      cgst_amount =
        round(c.s_cgst * (c.already_returned + c.quantity) / c.sold_qty, 2)
        - round(c.s_cgst * c.already_returned / c.sold_qty, 2),
      sgst_amount =
        round(c.s_sgst * (c.already_returned + c.quantity) / c.sold_qty, 2)
        - round(c.s_sgst * c.already_returned / c.sold_qty, 2),
      igst_amount =
        round(c.s_igst * (c.already_returned + c.quantity) / c.sold_qty, 2)
        - round(c.s_igst * c.already_returned / c.sold_qty, 2)
  where true;

  update pg_temp._return_cart c
  set line_total = c.taxable_amount + c.cgst_amount + c.sgst_amount + c.igst_amount
  where true;

  select coalesce(sum(c.taxable_amount), 0), coalesce(sum(c.cgst_amount), 0),
         coalesce(sum(c.sgst_amount), 0), coalesce(sum(c.igst_amount), 0),
         coalesce(sum(c.line_total), 0)
    into v_taxable, v_cgst, v_sgst, v_igst, v_total
  from pg_temp._return_cart c;

  v_tax := v_cgst + v_sgst + v_igst;

  -- Refunds (checked before anything is saved) ----------------------------------------
  for v_ref in
    select t.e as e from jsonb_array_elements(v_refunds) as t(e)
  loop
    v_method := lower(trim(coalesce(v_ref.e->>'method', '')));
    if v_method not in ('cash', 'upi', 'card') then
      raise exception 'The refund method must be cash, UPI or card';
    end if;

    v_amount := round(coalesce(nullif(v_ref.e->>'amount', '')::numeric, 0), 2);
    if v_amount <= 0 then
      raise exception 'Every refund must be more than 0';
    end if;

    v_ref_total := v_ref_total + v_amount;
  end loop;

  select * into v_fig from public.sale_balance_figures(p_sale_id);
  v_refund_due_after := greatest(v_fig.net_paid - (v_fig.net_total - v_total), 0);

  -- Rule 1: the refunds cannot be more than the value of THIS return
  if v_ref_total > v_total then
    raise exception 'The refund (%) is more than the value of this return (%)',
      v_ref_total, v_total;
  end if;

  -- Rule 2: the refunds cannot be more than the shop owes the customer for the whole bill
  if v_ref_total > v_refund_due_after then
    raise exception 'The refund (%) is more than the amount owed to the customer after this return (%)',
      v_ref_total, v_refund_due_after;
  end if;

  -- Return number (gapless: a failed return does not use up a number) ----------------------
  v_fy := case
    when extract(month from v_date) >= 4 then extract(year from v_date)::integer
    else extract(year from v_date)::integer - 1
  end;

  v_series := 'RETURNS-' || to_char(v_fy % 100, 'FM00') || to_char((v_fy + 1) % 100, 'FM00');

  insert into public.invoice_counters (series, last_number)
  values (v_series, 1)
  on conflict (series) do update set last_number = public.invoice_counters.last_number + 1
  returning last_number into v_no;

  v_number := 'RET-' || to_char(v_fy % 100, 'FM00') || to_char((v_fy + 1) % 100, 'FM00') || '-' ||
    case when v_no >= 1000000 then v_no::text else lpad(v_no::text, 6, '0') end;

  -- Save the return -----------------------------------------------------------------------------
  insert into public.sale_returns (
    return_number, return_date, sale_id, client_token, reason,
    taxable_amount, cgst_amount, sgst_amount, igst_amount, tax_total, total_amount,
    created_by, created_by_name
  )
  values (
    v_number, v_date, p_sale_id, p_client_token, v_reason,
    v_taxable, v_cgst, v_sgst, v_igst, v_tax, v_total,
    v_uid, coalesce(public.current_user_display_name(), 'System')
  )
  returning id into v_return_id;

  insert into public.sale_return_items (
    return_id, line_no, sale_item_id, variant_id,
    product_name, sku, size, colour, hsn_code, gst_rate,
    quantity, restock,
    taxable_amount, cgst_amount, sgst_amount, igst_amount, line_total
  )
  select
    v_return_id, c.line_no, c.sale_item_id, c.variant_id,
    c.product_name, c.sku, c.size, c.colour, c.hsn_code, c.gst_rate,
    c.quantity, c.restock,
    c.taxable_amount, c.cgst_amount, c.sgst_amount, c.igst_amount, c.line_total
  from pg_temp._return_cart c
  order by c.line_no;

  -- Put the items back in stock (only those marked restock), always in the same order
  perform v.id
  from public.product_variants v
  where v.id in (select c.variant_id from pg_temp._return_cart c where c.restock)
  order by v.id
  for update;

  insert into public.stock_movements (variant_id, movement_type, quantity_change, reason, reference)
  select c.variant_id, 'sale_return', c.quantity, 'Sale return', v_number
  from pg_temp._return_cart c
  where c.restock
  order by c.variant_id;

  -- Record the refunds (each one is checked again by the database, one by one,
  -- against both refund rules, so several part refunds are added up correctly)
  for v_ref in
    select t.e as e from jsonb_array_elements(v_refunds) as t(e)
  loop
    insert into public.sale_refunds (return_id, method, amount, reference)
    values (
      v_return_id,
      lower(trim(v_ref.e->>'method')),
      round((v_ref.e->>'amount')::numeric, 2),
      left(trim(coalesce(v_ref.e->>'reference', '')), 100)
    );
  end loop;

  return public.return_result(v_return_id) || jsonb_build_object('duplicate', false);
end;
$function$;

-- Nobody can call the private function through the API: it is only used by
-- create_return() and create_exchange(), which run as the database owner.
revoke all on function public.create_return_internal(uuid, jsonb, text, jsonb, uuid, boolean)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 2. create_return(): same signature, own-bill rule always on
-- ---------------------------------------------------------------------
create or replace function public.create_return(
  p_sale_id uuid,
  p_items jsonb,
  p_reason text,
  p_refunds jsonb default '[]'::jsonb,
  p_client_token uuid default null::uuid
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  -- false = cashiers can only return from their own bills (owners from any bill)
  return public.create_return_internal(
    p_sale_id, p_items, p_reason, p_refunds, p_client_token, false
  );
end;
$function$;

-- ---------------------------------------------------------------------
-- 3. create_exchange(): any active staff member, any bill, credit from the database
-- ---------------------------------------------------------------------
create or replace function public.create_exchange(
  p_sale_id uuid,
  p_return_items jsonb,
  p_reason text,
  p_replacement_items jsonb,
  p_replacement_payments jsonb,
  p_exchange_credit numeric,
  p_remainder_action text,
  p_client_token uuid,
  p_bill_discount numeric default 0,
  p_customer_name text default ''::text,
  p_customer_phone text default ''::text,
  p_customer_gstin text default ''::text,
  p_customer_state_code text default ''::text,
  p_remainder_refund_method text default 'cash'::text,
  p_notes text default ''::text
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
DECLARE
  v_uid uuid := auth.uid();
  v_original public.sales%rowtype;
  v_return_token uuid;
  v_sale_token uuid;
  v_existing public.sale_exchanges%rowtype;
  v_return_id uuid;
  v_replacement_id uuid;
  v_return_result jsonb;
  v_sale_result jsonb;
  v_available numeric(12,2);
  v_credit numeric(12,2);
  v_remaining numeric(12,2);
  v_replacement_total numeric(12,2);
  v_replacement_paid numeric(12,2);
  v_customer_name text;
  v_customer_phone text;
  v_customer_gstin text;
  v_customer_state text;
  v_refund_method text;
  v_dup_refunded numeric(12,2);
  v_dup_credit numeric(12,2);
BEGIN
  IF v_uid IS NULL OR NOT public.is_staff() THEN
    RAISE EXCEPTION 'Active staff access required';
  END IF;

  IF p_client_token IS NULL THEN
    RAISE EXCEPTION 'Exchange token is required';
  END IF;

  -- Kept so the app can keep sending it, but it is NOT used: the credit is
  -- calculated below from the database records.
  IF p_exchange_credit IS NULL OR p_exchange_credit < 0 THEN
    RAISE EXCEPTION 'Exchange credit cannot be negative';
  END IF;

  IF p_remainder_action IS NULL OR p_remainder_action NOT IN (
    'cash_refund',
    'store_credit',
    'keep_balance'
  ) THEN
    RAISE EXCEPTION 'Invalid remaining balance option';
  END IF;

  v_refund_method := lower(trim(coalesce(p_remainder_refund_method, 'cash')));

  IF v_refund_method NOT IN ('cash', 'upi', 'card') THEN
    RAISE EXCEPTION 'Refund method must be cash, UPI or card';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended(p_client_token::text, 0)
  );

  SELECT *
  INTO v_existing
  FROM public.sale_exchanges
  WHERE client_token = p_client_token;

  IF FOUND THEN
    -- Another cashier's exchange is never shown, even with the same token.
    IF NOT public.is_owner()
       AND v_existing.created_by IS DISTINCT FROM v_uid THEN
      RAISE EXCEPTION 'This exchange token has already been used';
    END IF;

    -- Same keys as a new exchange, rebuilt from what was saved.
    SELECT coalesce(sum(f.amount), 0)
    INTO v_dup_refunded
    FROM public.sale_refunds f
    WHERE f.return_id = v_existing.return_id
      AND f.reference = 'Remaining amount after exchange';

    SELECT coalesce(sum(t.amount), 0)
    INTO v_dup_credit
    FROM public.store_credit_transactions t
    WHERE t.return_id = v_existing.return_id
      AND t.transaction_type = 'issued'
      AND t.reference = 'Remaining amount after exchange';

    RETURN jsonb_build_object(
      'duplicate', true,
      'exchange_id', v_existing.id,
      'exchange', to_jsonb(v_existing),
      'return', public.return_result(v_existing.return_id),
      'replacement', public.sale_result(v_existing.replacement_sale_id),
      'exchange_credit_used', v_existing.credit_used,
      'remaining_amount', v_dup_refunded + v_dup_credit,
      'remaining_action', CASE
        WHEN v_dup_credit > 0 THEN 'store_credit'
        WHEN v_dup_refunded > 0 THEN 'cash_refund'
        ELSE 'keep_balance'
      END
    );
  END IF;

  SELECT *
  INTO v_original
  FROM public.sales
  WHERE id = p_sale_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Original bill not found';
  END IF;

  -- Any active staff member may exchange against any bill (checked above).
  -- The "own bill only" rule still applies to normal returns and refunds.

  v_return_token := md5(p_client_token::text || ':return')::uuid;
  v_sale_token := md5(p_client_token::text || ':replacement')::uuid;

  -- Customer details of the replacement bill.
  -- Name: what was typed, otherwise the original bill's.
  v_customer_name := coalesce(
    nullif(trim(p_customer_name), ''),
    nullif(trim(v_original.customer_name), ''),
    ''
  );

  -- Phone: the ORIGINAL bill's phone always wins, so Store Credit goes to the
  -- bill's own customer. A phone typed in the form is used only when the
  -- original bill has none.
  v_customer_phone := coalesce(
    nullif(trim(v_original.customer_phone), ''),
    nullif(trim(p_customer_phone), ''),
    ''
  );

  -- GSTIN and state: a GSTIN typed now brings its own state; otherwise the
  -- original bill's GSTIN and state are kept.
  IF nullif(trim(p_customer_gstin), '') IS NOT NULL THEN
    v_customer_gstin := upper(trim(p_customer_gstin));
    v_customer_state := coalesce(nullif(trim(p_customer_state_code), ''), '');
  ELSE
    v_customer_gstin := coalesce(nullif(trim(v_original.customer_gstin), ''), '');
    v_customer_state := coalesce(
      nullif(trim(p_customer_state_code), ''),
      nullif(trim(v_original.customer_state_code), ''),
      ''
    );
  END IF;

  -- true = skip ONLY the own-bill rule; every other return check still runs.
  v_return_result := public.create_return_internal(
    p_sale_id,
    p_return_items,
    p_reason,
    '[]'::jsonb,
    v_return_token,
    true
  );

  SELECT id
  INTO v_return_id
  FROM public.sale_returns
  WHERE client_token = v_return_token;

  IF v_return_id IS NULL THEN
    RAISE EXCEPTION 'Could not retrieve the created return';
  END IF;

  -- What the shop owes the customer for this return (unpaid balance is
  -- already taken off first by the balance figures).
  v_available := coalesce(
    public.exchange_credit_available(v_return_id),
    0
  );

  -- Kept as before; switched off again before this function returns.
  PERFORM set_config('clothify.exchange_context', 'on', true);
  v_sale_result := public.create_sale(
    p_replacement_items,
    coalesce(p_replacement_payments, '[]'::jsonb),
    coalesce(p_bill_discount, 0),
    v_customer_name,
    v_customer_phone,
    v_customer_gstin,
    v_customer_state,
    left(
      'Exchange replacement for ' || v_original.invoice_number ||
      CASE
        WHEN trim(coalesce(p_notes, '')) <> ''
        THEN ': ' || trim(p_notes)
        ELSE ''
      END,
      500
    ),
    v_sale_token
  );

  SELECT id, total_amount, amount_paid
  INTO v_replacement_id, v_replacement_total, v_replacement_paid
  FROM public.sales
  WHERE client_token = v_sale_token
  FOR UPDATE;

  IF v_replacement_id IS NULL THEN
    RAISE EXCEPTION 'Could not retrieve the replacement bill';
  END IF;

  -- The credit used is decided here, never by the app: as much of the
  -- available credit as the replacement bill still needs after real payments.
  v_credit := round(
    least(v_available, greatest(v_replacement_total - v_replacement_paid, 0)),
    2
  );

  INSERT INTO public.sale_exchanges (
    return_id,
    original_sale_id,
    replacement_sale_id,
    credit_used,
    client_token,
    created_by
  )
  VALUES (
    v_return_id,
    p_sale_id,
    v_replacement_id,
    v_credit,
    p_client_token,
    v_uid
  );

  -- Final replacement balance validation
  IF EXISTS (
    SELECT 1
    FROM public.sale_balance_figures(v_replacement_id) f
    WHERE f.balance_due > 0
  ) AND v_customer_name = '' AND v_customer_phone = '' THEN
    RAISE EXCEPTION 'Please enter the customer name or phone for a bill that is not fully paid';
  END IF;

  v_remaining := round(v_available - v_credit, 2);

  IF v_remaining > 0 THEN
    IF p_remainder_action = 'cash_refund' THEN
      INSERT INTO public.sale_refunds (
        return_id, method, amount, reference
      )
      VALUES (
        v_return_id,
        v_refund_method,
        v_remaining,
        'Remaining amount after exchange'
      );

    ELSIF p_remainder_action = 'store_credit' THEN
      IF v_customer_phone = '' THEN
        RAISE EXCEPTION
          'Customer phone number is required to issue Store Credit';
      END IF;

      INSERT INTO public.store_credit_transactions (
        customer_name,
        customer_phone,
        transaction_type,
        amount,
        return_id,
        reference,
        created_by
      )
      VALUES (
        v_customer_name,
        v_customer_phone,
        'issued',
        v_remaining,
        v_return_id,
        'Remaining amount after exchange',
        v_uid
      );
    END IF;
  END IF;

  PERFORM set_config('clothify.exchange_context', 'off', true);

  RETURN jsonb_build_object(
    'duplicate', false,
    'exchange_id', (
      SELECT id
      FROM public.sale_exchanges
      WHERE client_token = p_client_token
    ),
    'return', public.return_result(v_return_id),
    'replacement', public.sale_result(v_replacement_id),
    'exchange_credit_used', v_credit,
    'remaining_amount', v_remaining,
    'remaining_action', p_remainder_action
  );
END;
$function$;

-- ---------------------------------------------------------------------
-- 4. Exact-invoice lookup for the Exchange screen (read-only)
--    One bill per call, by exact invoice number. It does not return payments,
--    costs, who created the bill, notes, shop details, the customer's phone
--    or GSTIN, or any list of bills.
-- ---------------------------------------------------------------------
create or replace function public.find_sale_for_exchange(p_invoice_number text)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'public'
as $function$
declare
  v_invoice text := upper(trim(coalesce(p_invoice_number, '')));
  v_sale public.sales%rowtype;
begin
  if auth.uid() is null or not public.is_staff() then
    raise exception 'You must be signed in with an active account to look up a bill';
  end if;

  if v_invoice = '' or length(v_invoice) > 40 then
    raise exception 'Enter the invoice number';
  end if;

  -- Invoice numbers are always saved in capitals, so this uses the unique index.
  select * into v_sale
  from public.sales
  where invoice_number = v_invoice;

  if not found then
    raise exception 'Bill not found';
  end if;

  return jsonb_build_object(
    'sale', jsonb_build_object(
      'id', v_sale.id,
      'invoice_number', v_sale.invoice_number,
      'invoice_date', v_sale.invoice_date,
      'customer_name', v_sale.customer_name,
      'has_customer_phone', trim(v_sale.customer_phone) <> '',
      'is_gst_bill', v_sale.is_gst_bill
    ),
    'items', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', si.id,
          'sale_item_id', si.id,
          'line_no', si.line_no,
          'product_name', si.product_name,
          'sku', si.sku,
          'size', si.size,
          'colour', si.colour,
          'unit_price', si.unit_price,
          'gst_rate', si.gst_rate,
          'quantity', si.quantity,
          'sold_quantity', si.quantity,
          'taxable_amount', si.taxable_amount,
          'cgst_amount', si.cgst_amount,
          'sgst_amount', si.sgst_amount,
          'igst_amount', si.igst_amount,
          'line_total', si.line_total,
          'returned_quantity', r.qty,
          'returnable_quantity', greatest(si.quantity - r.qty, 0)
        )
        order by si.line_no
      )
      from public.sale_items si
      cross join lateral (
        select coalesce(sum(ri.quantity), 0)::integer as qty
        from public.sale_return_items ri
        where ri.sale_item_id = si.id
      ) r
      where si.sale_id = v_sale.id
    ), '[]'::jsonb),
    'balance', (
      select jsonb_build_object(
        'net_total', f.net_total,
        'net_paid', f.net_paid,
        'balance_due', f.balance_due,
        'refund_due', f.refund_due
      )
      from public.sale_balance_figures(v_sale.id) f
    )
  );
end;
$function$;

-- ---------------------------------------------------------------------
-- 5. Exchange history: a cashier sees the exchanges they created (also on another
--    cashier's bill) and the exchanges made on their own bills. The owner sees all.
-- ---------------------------------------------------------------------
alter table public.sale_exchanges enable row level security;

drop policy if exists sale_exchanges_staff_read on public.sale_exchanges;
create policy sale_exchanges_staff_read on public.sale_exchanges
  for select to authenticated
  using (
    public.is_owner()
    or (
      public.is_staff()
      and (
        created_by = auth.uid()
        or exists (
          select 1 from public.sales s
          where s.id = sale_exchanges.original_sale_id
            and s.created_by = auth.uid()
        )
      )
    )
  );

-- ---------------------------------------------------------------------
-- 6. Execute rights, set explicitly
-- ---------------------------------------------------------------------
revoke all on function public.create_return(uuid, jsonb, text, jsonb, uuid) from public, anon;
grant execute on function public.create_return(uuid, jsonb, text, jsonb, uuid) to authenticated;

revoke all on function public.create_exchange(
  uuid, jsonb, text, jsonb, jsonb, numeric, text, uuid, numeric, text, text, text, text, text, text
) from public, anon;
grant execute on function public.create_exchange(
  uuid, jsonb, text, jsonb, jsonb, numeric, text, uuid, numeric, text, text, text, text, text, text
) to authenticated;

revoke all on function public.find_sale_for_exchange(text) from public, anon;
grant execute on function public.find_sale_for_exchange(text) to authenticated;

commit;

-- Make the API pick up the new function straight away.
notify pgrst, 'reload schema';