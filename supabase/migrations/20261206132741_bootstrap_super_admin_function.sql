/*
# Add bootstrap_super_admin helper

1. New Function
- `bootstrap_super_admin()` (SECURITY DEFINER): promotes the current user to super admin
  ONLY when no super admin exists yet on the platform. This lets the very first account
  created through the sign-up screen become the platform administrator.
  Once a super admin exists, the function does nothing, so no one can self-promote later.

2. Security
- EXECUTE revoked from PUBLIC and anon, granted to authenticated only.
*/

CREATE OR REPLACE FUNCTION public.bootstrap_super_admin()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  cnt int;
BEGIN
  SELECT count(*) INTO cnt FROM profiles WHERE is_super_admin;
  IF cnt = 0 THEN
    UPDATE profiles SET is_super_admin = true WHERE id = auth.uid();
  END IF;
END $$;

REVOKE EXECUTE ON FUNCTION public.bootstrap_super_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bootstrap_super_admin() TO authenticated;
