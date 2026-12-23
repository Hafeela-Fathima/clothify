BEGIN;

ALTER VIEW public.sale_balances
SET (security_invoker = true);

COMMIT;