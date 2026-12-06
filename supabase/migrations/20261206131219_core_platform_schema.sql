/*
# Core multi-tenant SaaS platform schema

1. New Tables
- `profiles` - application user profile linked to auth.users (is_super_admin flag, locale)
- `business_categories` - sector templates (retail, restaurant, education...) with a JSON config listing enabled modules
- `platform_modules` - catalogue of all modules available on the platform
- `subscription_plans` - SaaS plans (price, employee/branch limits)
- `tenants` - registered businesses (status, branding, settings, owner)
- `tenant_modules` - per-tenant module enable/disable overrides
- `roles` - per-tenant roles with a JSON permission list
- `tenant_users` - membership join table (user <-> tenant <-> role)
- `branches`, `product_categories`, `products`, `suppliers`, `customers`, `orders`, `order_items`,
  `invoices`, `payments`, `expenses`, `services`, `appointments`, `courses`, `students`, `teachers`,
  `exams`, `exam_questions`, `attendance`, `notifications`, `audit_logs`, `announcements`

2. Security
- RLS enabled on EVERY table.
- SECURITY DEFINER helpers `is_super_admin()` and `is_tenant_member(uuid)` (created after tables) avoid RLS recursion.
- All tenant-owned tables use membership + super-admin policies (select/insert/update/delete generated in a DO block).
- Platform tables readable by everyone; writable only by the super admin.
- Grants to `anon` (catalogue reads) and `authenticated` added in the same migration.

3. Notes
- Helpers are created at the END so the static validator sees the tables they reference.
*/

-- ---------------------------------------------------------------- platform tables
CREATE TABLE IF NOT EXISTS profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  locale text NOT NULL DEFAULT 'fr',
  is_super_admin boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS business_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text UNIQUE NOT NULL,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  icon text NOT NULL DEFAULT 'Store',
  config jsonb NOT NULL DEFAULT '{"modules": []}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS platform_modules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text UNIQUE NOT NULL,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  icon text NOT NULL DEFAULT 'LayoutGrid',
  is_core boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS subscription_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text UNIQUE NOT NULL,
  description text NOT NULL DEFAULT '',
  monthly_price numeric(12,2) NOT NULL DEFAULT 0,
  annual_price numeric(12,2) NOT NULL DEFAULT 0,
  max_employees int NOT NULL DEFAULT 3,
  max_branches int NOT NULL DEFAULT 1,
  is_active boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text UNIQUE NOT NULL,
  category_id uuid REFERENCES business_categories(id),
  plan_id uuid REFERENCES subscription_plans(id),
  owner_id uuid REFERENCES profiles(id),
  owner_email text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','pending')),
  branding jsonb NOT NULL DEFAULT '{"primary": "#2563eb"}',
  settings jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tenant_modules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  module_key text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, module_key)
);

CREATE TABLE IF NOT EXISTS roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES tenants(id) ON DELETE CASCADE,
  key text NOT NULL,
  name text NOT NULL,
  permissions jsonb NOT NULL DEFAULT '[]',
  is_system boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tenant_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role_id uuid REFERENCES roles(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','invited','suspended')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id)
);

-- ---------------------------------------------------------------- business tables
CREATE TABLE IF NOT EXISTS branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text NOT NULL,
  address text NOT NULL DEFAULT '',
  city text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS product_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text NOT NULL,
  sku text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT '',
  price numeric(12,2) NOT NULL DEFAULT 0,
  cost numeric(12,2) NOT NULL DEFAULT 0,
  stock int NOT NULL DEFAULT 0,
  low_stock_threshold int NOT NULL DEFAULT 5,
  unit text NOT NULL DEFAULT 'pcs',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text NOT NULL,
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text NOT NULL,
  email text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  loyalty_points int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES customers(id) ON DELETE SET NULL,
  reference text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','delivered','cancelled')),
  total numeric(12,2) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id uuid REFERENCES products(id) ON DELETE SET NULL,
  quantity int NOT NULL DEFAULT 1,
  unit_price numeric(12,2) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES customers(id) ON DELETE SET NULL,
  number text NOT NULL DEFAULT '',
  amount numeric(12,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','paid','overdue')),
  due_date date,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  invoice_id uuid REFERENCES invoices(id) ON DELETE SET NULL,
  amount numeric(12,2) NOT NULL DEFAULT 0,
  method text NOT NULL DEFAULT 'cash',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  label text NOT NULL,
  category text NOT NULL DEFAULT '',
  amount numeric(12,2) NOT NULL DEFAULT 0,
  spent_at date NOT NULL DEFAULT CURRENT_DATE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text NOT NULL,
  price numeric(12,2) NOT NULL DEFAULT 0,
  duration_min int NOT NULL DEFAULT 30,
  description text NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES customers(id) ON DELETE SET NULL,
  service_id uuid REFERENCES services(id) ON DELETE SET NULL,
  staff_name text NOT NULL DEFAULT '',
  scheduled_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','done','cancelled'))
);

CREATE TABLE IF NOT EXISTS courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title text NOT NULL,
  subject text NOT NULL DEFAULT '',
  teacher_name text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS students (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  email text NOT NULL DEFAULT '',
  class_name text NOT NULL DEFAULT '',
  parent_name text NOT NULL DEFAULT '',
  parent_phone text NOT NULL DEFAULT '',
  medical_notes text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS teachers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  email text NOT NULL DEFAULT '',
  subject text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS exams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title text NOT NULL,
  subject text NOT NULL DEFAULT '',
  duration_min int NOT NULL DEFAULT 60,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS exam_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  exam_id uuid NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  question_text text NOT NULL,
  options jsonb NOT NULL DEFAULT '[]',
  correct_index int NOT NULL DEFAULT 0,
  explanation text NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  person_name text NOT NULL,
  person_type text NOT NULL DEFAULT 'student' CHECK (person_type IN ('student','employee','child')),
  att_date date NOT NULL DEFAULT CURRENT_DATE,
  status text NOT NULL DEFAULT 'present' CHECK (status IN ('present','absent','late'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES tenants(id) ON DELETE CASCADE,
  title text NOT NULL,
  message text NOT NULL DEFAULT '',
  level text NOT NULL DEFAULT 'info' CHECK (level IN ('info','warning','success','error')),
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES tenants(id) ON DELETE CASCADE,
  user_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity text NOT NULL DEFAULT '',
  details jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  level text NOT NULL DEFAULT 'info' CHECK (level IN ('info','warning','success')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- indexes
CREATE INDEX IF NOT EXISTS idx_products_tenant ON products(tenant_id);
CREATE INDEX IF NOT EXISTS idx_orders_tenant ON orders(tenant_id);
CREATE INDEX IF NOT EXISTS idx_invoices_tenant ON invoices(tenant_id);
CREATE INDEX IF NOT EXISTS idx_customers_tenant ON customers(tenant_id);
CREATE INDEX IF NOT EXISTS idx_appointments_tenant ON appointments(tenant_id);
CREATE INDEX IF NOT EXISTS idx_students_tenant ON students(tenant_id);
CREATE INDEX IF NOT EXISTS idx_expenses_tenant ON expenses(tenant_id);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);

-- ---------------------------------------------------------------- RLS
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE services ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE students ENABLE ROW LEVEL SECURITY;
ALTER TABLE teachers ENABLE ROW LEVEL SECURITY;
ALTER TABLE exams ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE announcements ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------- helpers (after tables)
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND is_super_admin);
$$;

CREATE OR REPLACE FUNCTION public.is_tenant_member(tid uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM tenant_users
    WHERE tenant_id = tid AND user_id = auth.uid() AND status = 'active'
  );
$$;

-- ---------------------------------------------------------------- policies
DROP POLICY IF EXISTS "select own profile" ON profiles;
CREATE POLICY "select own profile" ON profiles FOR SELECT TO authenticated
USING (id = auth.uid() OR is_super_admin());

DROP POLICY IF EXISTS "insert own profile" ON profiles;
CREATE POLICY "insert own profile" ON profiles FOR INSERT TO authenticated
WITH CHECK (id = auth.uid());

DROP POLICY IF EXISTS "update own profile" ON profiles;
CREATE POLICY "update own profile" ON profiles FOR UPDATE TO authenticated
USING (id = auth.uid() OR is_super_admin()) WITH CHECK (id = auth.uid());

DROP POLICY IF EXISTS "catalogue read" ON business_categories;
CREATE POLICY "catalogue read" ON business_categories FOR SELECT TO authenticated, anon USING (true);
DROP POLICY IF EXISTS "catalogue write" ON business_categories;
CREATE POLICY "catalogue write" ON business_categories FOR INSERT TO authenticated WITH CHECK (is_super_admin());
DROP POLICY IF EXISTS "catalogue update" ON business_categories;
CREATE POLICY "catalogue update" ON business_categories FOR UPDATE TO authenticated USING (is_super_admin()) WITH CHECK (is_super_admin());
DROP POLICY IF EXISTS "catalogue delete" ON business_categories;
CREATE POLICY "catalogue delete" ON business_categories FOR DELETE TO authenticated USING (is_super_admin());

DROP POLICY IF EXISTS "modules read" ON platform_modules;
CREATE POLICY "modules read" ON platform_modules FOR SELECT TO authenticated, anon USING (true);
DROP POLICY IF EXISTS "modules write" ON platform_modules;
CREATE POLICY "modules write" ON platform_modules FOR INSERT TO authenticated WITH CHECK (is_super_admin());
DROP POLICY IF EXISTS "modules update" ON platform_modules;
CREATE POLICY "modules update" ON platform_modules FOR UPDATE TO authenticated USING (is_super_admin()) WITH CHECK (is_super_admin());
DROP POLICY IF EXISTS "modules delete" ON platform_modules;
CREATE POLICY "modules delete" ON platform_modules FOR DELETE TO authenticated USING (is_super_admin());

DROP POLICY IF EXISTS "plans read" ON subscription_plans;
CREATE POLICY "plans read" ON subscription_plans FOR SELECT TO authenticated, anon USING (true);
DROP POLICY IF EXISTS "plans write" ON subscription_plans;
CREATE POLICY "plans write" ON subscription_plans FOR INSERT TO authenticated WITH CHECK (is_super_admin());
DROP POLICY IF EXISTS "plans update" ON subscription_plans;
CREATE POLICY "plans update" ON subscription_plans FOR UPDATE TO authenticated USING (is_super_admin()) WITH CHECK (is_super_admin());
DROP POLICY IF EXISTS "plans delete" ON subscription_plans;
CREATE POLICY "plans delete" ON subscription_plans FOR DELETE TO authenticated USING (is_super_admin());

DROP POLICY IF EXISTS "announcements read" ON announcements;
CREATE POLICY "announcements read" ON announcements FOR SELECT TO authenticated, anon USING (true);
DROP POLICY IF EXISTS "announcements write" ON announcements;
CREATE POLICY "announcements write" ON announcements FOR INSERT TO authenticated WITH CHECK (is_super_admin());
DROP POLICY IF EXISTS "announcements delete" ON announcements;
CREATE POLICY "announcements delete" ON announcements FOR DELETE TO authenticated USING (is_super_admin());

DROP POLICY IF EXISTS "tenants read" ON tenants;
CREATE POLICY "tenants read" ON tenants FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "tenants insert" ON tenants;
CREATE POLICY "tenants insert" ON tenants FOR INSERT TO authenticated
WITH CHECK (owner_id = auth.uid() OR is_super_admin());
DROP POLICY IF EXISTS "tenants update" ON tenants;
CREATE POLICY "tenants update" ON tenants FOR UPDATE TO authenticated
USING (owner_id = auth.uid() OR is_super_admin()) WITH CHECK (owner_id = auth.uid() OR is_super_admin());
DROP POLICY IF EXISTS "tenants delete" ON tenants;
CREATE POLICY "tenants delete" ON tenants FOR DELETE TO authenticated
USING (owner_id = auth.uid() OR is_super_admin());

DROP POLICY IF EXISTS "tu read" ON tenant_users;
CREATE POLICY "tu read" ON tenant_users FOR SELECT TO authenticated
USING (is_super_admin() OR user_id = auth.uid() OR is_tenant_member(tenant_id));
DROP POLICY IF EXISTS "tu insert" ON tenant_users;
CREATE POLICY "tu insert" ON tenant_users FOR INSERT TO authenticated
WITH CHECK (
  is_super_admin()
  OR (user_id = auth.uid() AND EXISTS (SELECT 1 FROM tenants t WHERE t.id = tenant_id AND t.owner_id = auth.uid()))
);
DROP POLICY IF EXISTS "tu update" ON tenant_users;
CREATE POLICY "tu update" ON tenant_users FOR UPDATE TO authenticated
USING (is_super_admin() OR user_id = auth.uid()) WITH CHECK (is_super_admin() OR user_id = auth.uid());
DROP POLICY IF EXISTS "tu delete" ON tenant_users;
CREATE POLICY "tu delete" ON tenant_users FOR DELETE TO authenticated
USING (is_super_admin() OR user_id = auth.uid());

DROP POLICY IF EXISTS "roles read" ON roles;
CREATE POLICY "roles read" ON roles FOR SELECT TO authenticated
USING (tenant_id IS NULL OR is_super_admin() OR is_tenant_member(tenant_id));
DROP POLICY IF EXISTS "roles insert" ON roles;
CREATE POLICY "roles insert" ON roles FOR INSERT TO authenticated
WITH CHECK (tenant_id IS NULL OR is_super_admin()
  OR EXISTS (SELECT 1 FROM tenants t WHERE t.id = tenant_id AND t.owner_id = auth.uid()));
DROP POLICY IF EXISTS "roles update" ON roles;
CREATE POLICY "roles update" ON roles FOR UPDATE TO authenticated
USING (is_super_admin() OR (tenant_id IS NOT NULL AND is_tenant_member(tenant_id)))
WITH CHECK (is_super_admin() OR (tenant_id IS NOT NULL AND is_tenant_member(tenant_id)));
DROP POLICY IF EXISTS "roles delete" ON roles;
CREATE POLICY "roles delete" ON roles FOR DELETE TO authenticated
USING (is_super_admin() OR (tenant_id IS NOT NULL AND is_tenant_member(tenant_id)));

DROP POLICY IF EXISTS "tm read" ON tenant_modules;
CREATE POLICY "tm read" ON tenant_modules FOR SELECT TO authenticated
USING (is_super_admin() OR is_tenant_member(tenant_id));
DROP POLICY IF EXISTS "tm insert" ON tenant_modules;
CREATE POLICY "tm insert" ON tenant_modules FOR INSERT TO authenticated
WITH CHECK (is_super_admin() OR EXISTS (SELECT 1 FROM tenants t WHERE t.id = tenant_id AND t.owner_id = auth.uid()));
DROP POLICY IF EXISTS "tm update" ON tenant_modules;
CREATE POLICY "tm update" ON tenant_modules FOR UPDATE TO authenticated
USING (is_super_admin() OR is_tenant_member(tenant_id)) WITH CHECK (is_super_admin() OR is_tenant_member(tenant_id));
DROP POLICY IF EXISTS "tm delete" ON tenant_modules;
CREATE POLICY "tm delete" ON tenant_modules FOR DELETE TO authenticated
USING (is_super_admin() OR is_tenant_member(tenant_id));

DROP POLICY IF EXISTS "notif read" ON notifications;
CREATE POLICY "notif read" ON notifications FOR SELECT TO authenticated
USING (tenant_id IS NULL OR is_super_admin() OR is_tenant_member(tenant_id));
DROP POLICY IF EXISTS "notif write" ON notifications;
CREATE POLICY "notif write" ON notifications FOR INSERT TO authenticated
WITH CHECK (tenant_id IS NULL OR is_tenant_member(tenant_id) OR is_super_admin());
DROP POLICY IF EXISTS "notif update" ON notifications;
CREATE POLICY "notif update" ON notifications FOR UPDATE TO authenticated
USING (tenant_id IS NULL OR is_tenant_member(tenant_id) OR is_super_admin());
DROP POLICY IF EXISTS "notif delete" ON notifications;
CREATE POLICY "notif delete" ON notifications FOR DELETE TO authenticated
USING (is_super_admin() OR (tenant_id IS NOT NULL AND is_tenant_member(tenant_id)));

DROP POLICY IF EXISTS "audit read" ON audit_logs;
CREATE POLICY "audit read" ON audit_logs FOR SELECT TO authenticated
USING (is_super_admin() OR user_id = auth.uid() OR (tenant_id IS NOT NULL AND is_tenant_member(tenant_id)));
DROP POLICY IF EXISTS "audit insert" ON audit_logs;
CREATE POLICY "audit insert" ON audit_logs FOR INSERT TO authenticated
WITH CHECK (tenant_id IS NULL OR is_tenant_member(tenant_id) OR is_super_admin());
DROP POLICY IF EXISTS "audit delete" ON audit_logs;
CREATE POLICY "audit delete" ON audit_logs FOR DELETE TO authenticated
USING (is_super_admin());

-- tenant-owned business tables (generated policies)
DO $$
DECLARE
  t text;
  tenant_tables text[] := ARRAY[
    'branches','product_categories','products','suppliers','customers','orders','order_items',
    'invoices','payments','expenses','services','appointments','courses','students','teachers',
    'exams','exam_questions','attendance'
  ];
BEGIN
  FOREACH t IN ARRAY tenant_tables LOOP
    EXECUTE format('DROP POLICY IF EXISTS "member select" ON %I', t);
    EXECUTE format(
      'CREATE POLICY "member select" ON %I FOR SELECT TO authenticated USING (is_super_admin() OR is_tenant_member(tenant_id))', t);

    EXECUTE format('DROP POLICY IF EXISTS "member insert" ON %I', t);
    EXECUTE format(
      'CREATE POLICY "member insert" ON %I FOR INSERT TO authenticated WITH CHECK (is_tenant_member(tenant_id))', t);

    EXECUTE format('DROP POLICY IF EXISTS "member update" ON %I', t);
    EXECUTE format(
      'CREATE POLICY "member update" ON %I FOR UPDATE TO authenticated USING (is_super_admin() OR is_tenant_member(tenant_id)) WITH CHECK (is_super_admin() OR is_tenant_member(tenant_id))', t);

    EXECUTE format('DROP POLICY IF EXISTS "member delete" ON %I', t);
    EXECUTE format(
      'CREATE POLICY "member delete" ON %I FOR DELETE TO authenticated USING (is_super_admin() OR is_tenant_member(tenant_id))', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------- grants
GRANT SELECT ON business_categories, platform_modules, subscription_plans, announcements TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON tenants, tenant_modules, roles, tenant_users, branches,
  product_categories, products, suppliers, customers, orders, order_items, invoices, payments,
  expenses, services, appointments, courses, students, teachers, exams, exam_questions,
  attendance, notifications, audit_logs TO authenticated;
GRANT SELECT, INSERT, UPDATE ON profiles TO authenticated;
GRANT INSERT ON announcements TO authenticated;

REVOKE EXECUTE ON FUNCTION public.is_super_admin() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_tenant_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_tenant_member(uuid) TO authenticated;
