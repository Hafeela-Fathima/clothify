-- Clothify Exchange foundation
-- Separate exchange ledger. Does not create fake cash/UPI/card payments.

CREATE TABLE public.sale_exchanges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  return_id uuid NOT NULL UNIQUE
    REFERENCES public.sale_returns(id) ON DELETE RESTRICT,
  original_sale_id uuid NOT NULL
    REFERENCES public.sales(id) ON DELETE RESTRICT,
  replacement_sale_id uuid NOT NULL UNIQUE
    REFERENCES public.sales(id) ON DELETE RESTRICT,
  credit_used numeric(12,2) NOT NULL
    CHECK (credit_used > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL DEFAULT auth.uid()
);

CREATE INDEX sale_exchanges_original_sale_idx
  ON public.sale_exchanges(original_sale_id);

CREATE INDEX sale_exchanges_replacement_sale_idx
  ON public.sale_exchanges(replacement_sale_id);

ALTER TABLE public.sale_exchanges ENABLE ROW LEVEL SECURITY;

CREATE POLICY sale_exchanges_staff_read
ON public.sale_exchanges
FOR SELECT
TO authenticated
USING (
  public.is_owner()
  OR EXISTS (
    SELECT 1
    FROM public.sales s
    WHERE s.id = original_sale_id
      AND s.created_by = auth.uid()
  )
);

REVOKE INSERT, UPDATE, DELETE
ON public.sale_exchanges
FROM anon, authenticated;

GRANT SELECT
ON public.sale_exchanges
TO authenticated;

CREATE OR REPLACE FUNCTION public.block_exchange_changes()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Exchange records cannot be changed or deleted';
END;
$$;

CREATE TRIGGER sale_exchanges_no_change
BEFORE UPDATE OR DELETE ON public.sale_exchanges
FOR EACH ROW
EXECUTE FUNCTION public.block_exchange_changes();

CREATE OR REPLACE FUNCTION public.exchange_credit_available(
  p_sale_id uuid
)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT COALESCE(
    SUM(e.credit_used), 0
  )
  FROM public.sale_exchanges e
  WHERE e.original_sale_id = p_sale_id;
$$;


CREATE OR REPLACE FUNCTION public.exchange_credit_available(
  p_return_id uuid
)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT GREATEST(
    LEAST(
      r.total_amount - COALESCE(f.refunded, 0),
      b.refund_due
    ) - COALESCE(e.used, 0),
    0
  )
  FROM public.sale_returns r
  CROSS JOIN LATERAL public.sale_balance_figures(r.sale_id) b
  CROSS JOIN LATERAL (
    SELECT SUM(amount) AS refunded
    FROM public.sale_refunds
    WHERE return_id = r.id
  ) f
  CROSS JOIN LATERAL (
    SELECT SUM(credit_used) AS used
    FROM public.sale_exchanges
    WHERE return_id = r.id
  ) e
  WHERE r.id = p_return_id;
$$;


