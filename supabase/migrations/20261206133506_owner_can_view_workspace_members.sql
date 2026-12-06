/*
# Owners can view members of their own workspace

1. Security changes
- `tenant_users`: new SELECT policy "tu owner read" — the owner of a tenant can read all
  membership rows of that tenant, even if the owner is not themself a member row
  (membership of the owner is optional). This lets the workspace "Employés" screen list
  the team.
- `profiles`: the "select own profile" policy is extended so a tenant owner can read the
  basic profiles (name, e-mail) of the members of the workspaces they own. Only owner
  workspaces benefit; ordinary members still see only their own profile.

2. Notes
- No new tables. No data changes.
- INSERT into tenant_users is NOT opened to owners: membership writes go through the
  `tenant-users` edge function which verifies ownership server-side with the service key.
*/

DROP POLICY IF EXISTS "tu owner read" ON tenant_users;
CREATE POLICY "tu owner read" ON tenant_users FOR SELECT TO authenticated
USING (
  EXISTS (SELECT 1 FROM tenants t WHERE t.id = tenant_id AND t.owner_id = auth.uid())
);

DROP POLICY IF EXISTS "select own profile" ON profiles;
CREATE POLICY "select own profile" ON profiles FOR SELECT TO authenticated
USING (
  id = auth.uid()
  OR is_super_admin()
  OR EXISTS (
    SELECT 1 FROM tenant_users tu
    WHERE tu.user_id = profiles.id
      AND EXISTS (SELECT 1 FROM tenants t WHERE t.id = tu.tenant_id AND t.owner_id = auth.uid())
  )
);
