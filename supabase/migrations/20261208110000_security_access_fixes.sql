-- Security and access-control hardening for the multi-tenant platform.
-- Apply this migration before exposing the application to real users.

-- The client may edit ordinary profile fields, but never the privilege flag.
REVOKE INSERT, UPDATE ON public.profiles FROM authenticated;
GRANT INSERT (id, full_name, email, locale), UPDATE (id, full_name, email, locale)
  ON public.profiles TO authenticated;

DROP POLICY IF EXISTS "insert own profile" ON public.profiles;
CREATE POLICY "insert own profile" ON public.profiles FOR INSERT TO authenticated
  WITH CHECK (id = auth.uid());

DROP POLICY IF EXISTS "update own profile" ON public.profiles;
CREATE POLICY "update own profile" ON public.profiles FOR UPDATE TO authenticated
  USING (id = auth.uid() OR public.is_super_admin())
  WITH CHECK (id = auth.uid() OR public.is_super_admin());

-- Membership changes are performed by the tenant-users Edge Function (service role).
-- A member must not be able to rewrite their own tenant_id, role_id, or status.
REVOKE UPDATE, DELETE ON public.tenant_users FROM authenticated;

-- Bootstrap must serialize concurrent first-user signups.
CREATE OR REPLACE FUNCTION public.bootstrap_super_admin()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(20261206, 1);
  IF auth.uid() IS NULL THEN
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE is_super_admin) THEN
    UPDATE public.profiles SET is_super_admin = true WHERE id = auth.uid();
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.bootstrap_super_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bootstrap_super_admin() TO authenticated;

CREATE OR REPLACE FUNCTION public.is_tenant_member(tid uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tenant_users tu
    JOIN public.tenants t ON t.id = tu.tenant_id
    WHERE tu.tenant_id = tid
      AND tu.user_id = auth.uid()
      AND tu.status = 'active'
      AND t.status = 'active'
  );
$$;
REVOKE EXECUTE ON FUNCTION public.is_tenant_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_tenant_member(uuid) TO authenticated;

-- Central role-aware check used by tenant-owned table policies.
CREATE OR REPLACE FUNCTION public.has_tenant_permission(tid uuid, requested_permission text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT public.is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.tenants t
      WHERE t.id = tid AND t.owner_id = auth.uid() AND t.status = 'active'
    )
    OR EXISTS (
      SELECT 1
      FROM public.tenant_users tu
      JOIN public.roles r ON r.id = tu.role_id
      WHERE tu.tenant_id = tid
        AND tu.user_id = auth.uid()
        AND tu.status = 'active'
        AND (
          r.permissions ? '*'
          OR r.permissions ? requested_permission
          OR r.permissions ? (split_part(requested_permission, '.', 1) || '.*')
          OR r.permissions ? ('*.' || split_part(requested_permission, '.', 2))
        )
    );
$$;
REVOKE EXECUTE ON FUNCTION public.has_tenant_permission(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_tenant_permission(uuid, text) TO authenticated;

-- Only workspace members, owners and platform admins can read workspace metadata.
DROP POLICY IF EXISTS "tenants read" ON public.tenants;
CREATE POLICY "tenants read" ON public.tenants FOR SELECT TO authenticated
  USING (owner_id = auth.uid() OR public.is_tenant_member(id) OR public.is_super_admin());

-- System/global roles are writable only by platform admins. Tenant roles are managed
-- only by the tenant owner or a platform admin.
DROP POLICY IF EXISTS "roles insert" ON public.roles;
CREATE POLICY "roles insert" ON public.roles FOR INSERT TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR (tenant_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.tenants t WHERE t.id = tenant_id AND t.owner_id = auth.uid()
    ))
  );
DROP POLICY IF EXISTS "roles update" ON public.roles;
CREATE POLICY "roles update" ON public.roles FOR UPDATE TO authenticated
  USING (
    public.is_super_admin()
    OR (tenant_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.tenants t WHERE t.id = tenant_id AND t.owner_id = auth.uid()
    ))
  )
  WITH CHECK (
    public.is_super_admin()
    OR (tenant_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.tenants t WHERE t.id = tenant_id AND t.owner_id = auth.uid()
    ))
  );
DROP POLICY IF EXISTS "roles delete" ON public.roles;
CREATE POLICY "roles delete" ON public.roles FOR DELETE TO authenticated
  USING (
    public.is_super_admin()
    OR (tenant_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.tenants t WHERE t.id = tenant_id AND t.owner_id = auth.uid()
    ))
  );

-- Tenant module configuration is an owner/admin setting, not a member permission.
DROP POLICY IF EXISTS "tm insert" ON public.tenant_modules;
CREATE POLICY "tm insert" ON public.tenant_modules FOR INSERT TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR EXISTS (SELECT 1 FROM public.tenants t WHERE t.id = tenant_id AND t.owner_id = auth.uid())
  );
DROP POLICY IF EXISTS "tm update" ON public.tenant_modules;
CREATE POLICY "tm update" ON public.tenant_modules FOR UPDATE TO authenticated
  USING (
    public.is_super_admin()
    OR EXISTS (SELECT 1 FROM public.tenants t WHERE t.id = tenant_id AND t.owner_id = auth.uid())
  )
  WITH CHECK (
    public.is_super_admin()
    OR EXISTS (SELECT 1 FROM public.tenants t WHERE t.id = tenant_id AND t.owner_id = auth.uid())
  );
DROP POLICY IF EXISTS "tm delete" ON public.tenant_modules;
CREATE POLICY "tm delete" ON public.tenant_modules FOR DELETE TO authenticated
  USING (
    public.is_super_admin()
    OR EXISTS (SELECT 1 FROM public.tenants t WHERE t.id = tenant_id AND t.owner_id = auth.uid())
  );

-- Replace broad "any active member can do anything" policies with role permissions.
DO $$
DECLARE
  tbl text;
  module_key text;
BEGIN
  FOR tbl, module_key IN
    SELECT * FROM (VALUES
      ('branches', 'branches'),
      ('product_categories', 'products'),
      ('products', 'products'),
      ('suppliers', 'suppliers'),
      ('customers', 'customers'),
      ('orders', 'orders'),
      ('order_items', 'orders'),
      ('invoices', 'invoices'),
      ('payments', 'payments'),
      ('expenses', 'expenses'),
      ('services', 'services'),
      ('appointments', 'appointments'),
      ('courses', 'courses'),
      ('students', 'students'),
      ('teachers', 'teachers'),
      ('exams', 'exams'),
      ('exam_questions', 'exams'),
      ('attendance', 'attendance')
    ) AS table_map(table_name, module_name)
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'member select', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.has_tenant_permission(tenant_id, %L))',
      'member select', tbl, module_key || '.view'
    );

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'member insert', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (public.has_tenant_permission(tenant_id, %L))',
      'member insert', tbl, module_key || '.create'
    );

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'member update', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (public.has_tenant_permission(tenant_id, %L)) WITH CHECK (public.has_tenant_permission(tenant_id, %L))',
      'member update', tbl, module_key || '.edit', module_key || '.edit'
    );

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'member delete', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (public.has_tenant_permission(tenant_id, %L))',
      'member delete', tbl, module_key || '.edit'
    );
  END LOOP;
END;
$$;

-- Global notifications are platform-admin-only; tenant notifications require membership.
DROP POLICY IF EXISTS "notif write" ON public.notifications;
CREATE POLICY "notif write" ON public.notifications FOR INSERT TO authenticated
  WITH CHECK (
    (tenant_id IS NULL AND public.is_super_admin())
    OR (tenant_id IS NOT NULL AND public.has_tenant_permission(tenant_id, 'notifications.create'))
  );
DROP POLICY IF EXISTS "notif update" ON public.notifications;
CREATE POLICY "notif update" ON public.notifications FOR UPDATE TO authenticated
  USING (
    (tenant_id IS NULL AND public.is_super_admin())
    OR (tenant_id IS NOT NULL AND public.has_tenant_permission(tenant_id, 'notifications.edit'))
  )
  WITH CHECK (
    (tenant_id IS NULL AND public.is_super_admin())
    OR (tenant_id IS NOT NULL AND public.has_tenant_permission(tenant_id, 'notifications.edit'))
  );
DROP POLICY IF EXISTS "notif delete" ON public.notifications;
CREATE POLICY "notif delete" ON public.notifications FOR DELETE TO authenticated
  USING (
    (tenant_id IS NULL AND public.is_super_admin())
    OR (tenant_id IS NOT NULL AND public.has_tenant_permission(tenant_id, 'notifications.edit'))
  );

-- Audit events must come from trusted server-side code, not arbitrary client inserts.
DROP POLICY IF EXISTS "audit insert" ON public.audit_logs;
REVOKE INSERT, UPDATE, DELETE ON public.audit_logs FROM authenticated;

-- The policies already restrict catalogue writes to Super Admins; grant the SQL
-- privileges they need so the platform administration screens can actually work.
GRANT INSERT, UPDATE, DELETE ON public.business_categories, public.platform_modules,
  public.subscription_plans TO authenticated;
GRANT INSERT, DELETE ON public.announcements TO authenticated;

-- Enforce tenant equality for foreign-key references as well as row-level access.
CREATE OR REPLACE FUNCTION public.check_tenant_reference_consistency()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  referenced_tenant uuid;
BEGIN
  IF TG_TABLE_NAME = 'orders' AND NEW.customer_id IS NOT NULL THEN
    SELECT tenant_id INTO referenced_tenant FROM public.customers WHERE id = NEW.customer_id;
    IF referenced_tenant IS DISTINCT FROM NEW.tenant_id THEN
      RAISE EXCEPTION 'customer must belong to the same tenant';
    END IF;
  ELSIF TG_TABLE_NAME = 'order_items' THEN
    SELECT tenant_id INTO referenced_tenant FROM public.orders WHERE id = NEW.order_id;
    IF referenced_tenant IS DISTINCT FROM NEW.tenant_id THEN
      RAISE EXCEPTION 'order must belong to the same tenant';
    END IF;
    IF NEW.product_id IS NOT NULL THEN
      SELECT tenant_id INTO referenced_tenant FROM public.products WHERE id = NEW.product_id;
      IF referenced_tenant IS DISTINCT FROM NEW.tenant_id THEN
        RAISE EXCEPTION 'product must belong to the same tenant';
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'invoices' AND NEW.customer_id IS NOT NULL THEN
    SELECT tenant_id INTO referenced_tenant FROM public.customers WHERE id = NEW.customer_id;
    IF referenced_tenant IS DISTINCT FROM NEW.tenant_id THEN
      RAISE EXCEPTION 'customer must belong to the same tenant';
    END IF;
  ELSIF TG_TABLE_NAME = 'payments' AND NEW.invoice_id IS NOT NULL THEN
    SELECT tenant_id INTO referenced_tenant FROM public.invoices WHERE id = NEW.invoice_id;
    IF referenced_tenant IS DISTINCT FROM NEW.tenant_id THEN
      RAISE EXCEPTION 'invoice must belong to the same tenant';
    END IF;
  ELSIF TG_TABLE_NAME = 'appointments' THEN
    IF NEW.customer_id IS NOT NULL THEN
      SELECT tenant_id INTO referenced_tenant FROM public.customers WHERE id = NEW.customer_id;
      IF referenced_tenant IS DISTINCT FROM NEW.tenant_id THEN
        RAISE EXCEPTION 'customer must belong to the same tenant';
      END IF;
    END IF;
    IF NEW.service_id IS NOT NULL THEN
      SELECT tenant_id INTO referenced_tenant FROM public.services WHERE id = NEW.service_id;
      IF referenced_tenant IS DISTINCT FROM NEW.tenant_id THEN
        RAISE EXCEPTION 'service must belong to the same tenant';
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'exam_questions' THEN
    SELECT tenant_id INTO referenced_tenant FROM public.exams WHERE id = NEW.exam_id;
    IF referenced_tenant IS DISTINCT FROM NEW.tenant_id THEN
      RAISE EXCEPTION 'exam must belong to the same tenant';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.check_tenant_reference_consistency() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS orders_tenant_reference_check ON public.orders;
CREATE TRIGGER orders_tenant_reference_check BEFORE INSERT OR UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.check_tenant_reference_consistency();
DROP TRIGGER IF EXISTS order_items_tenant_reference_check ON public.order_items;
CREATE TRIGGER order_items_tenant_reference_check BEFORE INSERT OR UPDATE ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION public.check_tenant_reference_consistency();
DROP TRIGGER IF EXISTS invoices_tenant_reference_check ON public.invoices;
CREATE TRIGGER invoices_tenant_reference_check BEFORE INSERT OR UPDATE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.check_tenant_reference_consistency();
DROP TRIGGER IF EXISTS payments_tenant_reference_check ON public.payments;
CREATE TRIGGER payments_tenant_reference_check BEFORE INSERT OR UPDATE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.check_tenant_reference_consistency();
DROP TRIGGER IF EXISTS appointments_tenant_reference_check ON public.appointments;
CREATE TRIGGER appointments_tenant_reference_check BEFORE INSERT OR UPDATE ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.check_tenant_reference_consistency();
DROP TRIGGER IF EXISTS exam_questions_tenant_reference_check ON public.exam_questions;
CREATE TRIGGER exam_questions_tenant_reference_check BEFORE INSERT OR UPDATE ON public.exam_questions
  FOR EACH ROW EXECUTE FUNCTION public.check_tenant_reference_consistency();
