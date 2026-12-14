ALTER TABLE public.my_active_accounts
  ADD COLUMN IF NOT EXISTS nt_display_name text;

CREATE UNIQUE INDEX IF NOT EXISTS my_active_accounts_nt_display_name_unique
  ON public.my_active_accounts (nt_display_name)
  WHERE nt_display_name IS NOT NULL;

CREATE OR REPLACE FUNCTION public.assign_ninja_trader_account(
  p_ref text,
  p_nt_display_name text
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF p_nt_display_name IS NOT NULL THEN
    UPDATE public.my_active_accounts
    SET nt_display_name = NULL
    WHERE nt_display_name = p_nt_display_name
      AND ref <> p_ref;
  END IF;

  UPDATE public.my_active_accounts
  SET nt_display_name = p_nt_display_name
  WHERE ref = p_ref;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No active account exists with ref %', p_ref;
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.assign_ninja_trader_account(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.assign_ninja_trader_account(text, text) TO authenticated;
