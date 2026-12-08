CREATE TABLE IF NOT EXISTS auth_users (
  id CHAR(36) PRIMARY KEY,
  email VARCHAR(320) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  email_verified_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_auth_users_email (email)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS profiles (
  id CHAR(36) PRIMARY KEY,
  full_name VARCHAR(180) NOT NULL DEFAULT '',
  email VARCHAR(320) NOT NULL DEFAULT '',
  locale VARCHAR(5) NOT NULL DEFAULT 'fr',
  is_super_admin BOOLEAN NOT NULL DEFAULT FALSE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_profiles_auth_user FOREIGN KEY (id) REFERENCES auth_users(id) ON DELETE CASCADE,
  KEY idx_profiles_created_at (created_at),
  KEY idx_profiles_email (email)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS business_categories (
  id CHAR(36) PRIMARY KEY,
  `key` VARCHAR(80) NOT NULL UNIQUE,
  name VARCHAR(160) NOT NULL,
  description TEXT NOT NULL,
  icon VARCHAR(80) NOT NULL DEFAULT 'Store',
  config JSON NOT NULL DEFAULT (JSON_OBJECT()),
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS platform_modules (
  id CHAR(36) PRIMARY KEY,
  `key` VARCHAR(80) NOT NULL UNIQUE,
  name VARCHAR(160) NOT NULL,
  description TEXT NOT NULL,
  icon VARCHAR(80) NOT NULL DEFAULT 'LayoutGrid',
  is_core BOOLEAN NOT NULL DEFAULT FALSE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS subscription_plans (
  id CHAR(36) PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE,
  description TEXT NOT NULL,
  monthly_price DECIMAL(12,2) NOT NULL DEFAULT 0,
  annual_price DECIMAL(12,2) NOT NULL DEFAULT 0,
  max_employees INT NOT NULL DEFAULT 3,
  max_branches INT NOT NULL DEFAULT 1,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INT NOT NULL DEFAULT 0
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS tenants (
  id CHAR(36) PRIMARY KEY,
  name VARCHAR(180) NOT NULL,
  slug VARCHAR(180) NOT NULL UNIQUE,
  category_id CHAR(36) NULL,
  plan_id CHAR(36) NULL,
  owner_id CHAR(36) NULL,
  owner_email VARCHAR(320) NOT NULL DEFAULT '',
  status ENUM('active','suspended','pending') NOT NULL DEFAULT 'active',
  branding JSON NOT NULL DEFAULT (JSON_OBJECT()),
  settings JSON NOT NULL DEFAULT (JSON_OBJECT()),
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_tenants_category FOREIGN KEY (category_id) REFERENCES business_categories(id) ON DELETE SET NULL,
  CONSTRAINT fk_tenants_plan FOREIGN KEY (plan_id) REFERENCES subscription_plans(id) ON DELETE SET NULL,
  CONSTRAINT fk_tenants_owner FOREIGN KEY (owner_id) REFERENCES profiles(id) ON DELETE SET NULL,
  KEY idx_tenants_owner (owner_id),
  KEY idx_tenants_status (status),
  KEY idx_tenants_created_at (created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS roles (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NULL,
  `key` VARCHAR(80) NOT NULL,
  name VARCHAR(160) NOT NULL,
  permissions JSON NOT NULL DEFAULT (JSON_ARRAY()),
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_roles_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  KEY idx_roles_key (`key`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS tenant_users (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  role_id CHAR(36) NULL,
  status ENUM('active','invited','suspended') NOT NULL DEFAULT 'active',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_tenant_users_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  CONSTRAINT fk_tenant_users_profile FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE,
  CONSTRAINT fk_tenant_users_role FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE SET NULL,
  UNIQUE KEY uq_tenant_users_membership (tenant_id, user_id),
  KEY idx_tenant_users_user_status (user_id, status),
  KEY idx_tenant_users_role (role_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS tenant_modules (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  module_key VARCHAR(80) NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  CONSTRAINT fk_tenant_modules_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  UNIQUE KEY uq_tenant_modules (tenant_id, module_key),
  KEY idx_tenant_modules_module (module_key)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS branches (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  name VARCHAR(180) NOT NULL,
  address TEXT NOT NULL,
  city VARCHAR(160) NOT NULL DEFAULT '',
  phone VARCHAR(80) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_branches_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  KEY idx_branches_tenant (tenant_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS product_categories (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  name VARCHAR(160) NOT NULL,
  CONSTRAINT fk_product_categories_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  KEY idx_product_categories_tenant (tenant_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS products (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  name VARCHAR(180) NOT NULL,
  sku VARCHAR(100) NOT NULL DEFAULT '',
  category VARCHAR(160) NOT NULL DEFAULT '',
  price DECIMAL(12,2) NOT NULL DEFAULT 0,
  cost DECIMAL(12,2) NOT NULL DEFAULT 0,
  stock INT NOT NULL DEFAULT 0,
  low_stock_threshold INT NOT NULL DEFAULT 5,
  unit VARCHAR(40) NOT NULL DEFAULT 'pcs',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_products_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  UNIQUE KEY uq_products_tenant_id (tenant_id, id),
  KEY idx_products_tenant (tenant_id),
  KEY idx_products_name (tenant_id, name),
  KEY idx_products_sku (tenant_id, sku)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS suppliers (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  name VARCHAR(180) NOT NULL,
  phone VARCHAR(80) NOT NULL DEFAULT '',
  email VARCHAR(320) NOT NULL DEFAULT '',
  address TEXT NOT NULL,
  CONSTRAINT fk_suppliers_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  KEY idx_suppliers_tenant (tenant_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS customers (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  name VARCHAR(180) NOT NULL,
  email VARCHAR(320) NOT NULL DEFAULT '',
  phone VARCHAR(80) NOT NULL DEFAULT '',
  loyalty_points INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_customers_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  UNIQUE KEY uq_customers_tenant_id (tenant_id, id),
  KEY idx_customers_tenant (tenant_id),
  KEY idx_customers_name (tenant_id, name)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS orders (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  customer_id CHAR(36) NULL,
  reference VARCHAR(180) NOT NULL DEFAULT '',
  status ENUM('pending','confirmed','delivered','cancelled') NOT NULL DEFAULT 'pending',
  total DECIMAL(12,2) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_orders_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  CONSTRAINT fk_orders_customer_tenant FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id) ON DELETE RESTRICT,
  UNIQUE KEY uq_orders_tenant_id (tenant_id, id),
  KEY idx_orders_tenant (tenant_id),
  KEY idx_orders_created_at (tenant_id, created_at),
  KEY idx_orders_customer (customer_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS order_items (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  order_id CHAR(36) NOT NULL,
  product_id CHAR(36) NULL,
  quantity INT NOT NULL DEFAULT 1,
  unit_price DECIMAL(12,2) NOT NULL DEFAULT 0,
  CONSTRAINT fk_order_items_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  CONSTRAINT fk_order_items_order_tenant FOREIGN KEY (tenant_id, order_id) REFERENCES orders(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_order_items_product_tenant FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, id) ON DELETE RESTRICT,
  KEY idx_order_items_order (order_id),
  KEY idx_order_items_tenant (tenant_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS invoices (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  customer_id CHAR(36) NULL,
  number VARCHAR(120) NOT NULL DEFAULT '',
  amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  status ENUM('draft','sent','paid','overdue') NOT NULL DEFAULT 'draft',
  due_date DATE NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_invoices_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  CONSTRAINT fk_invoices_customer_tenant FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id) ON DELETE RESTRICT,
  UNIQUE KEY uq_invoices_tenant_id (tenant_id, id),
  KEY idx_invoices_tenant (tenant_id),
  KEY idx_invoices_created_at (tenant_id, created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS payments (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  invoice_id CHAR(36) NULL,
  amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  method VARCHAR(80) NOT NULL DEFAULT 'cash',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_payments_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  CONSTRAINT fk_payments_invoice_tenant FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoices(tenant_id, id) ON DELETE RESTRICT,
  KEY idx_payments_tenant (tenant_id),
  KEY idx_payments_invoice (invoice_id),
  KEY idx_payments_created_at (tenant_id, created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS expenses (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  label VARCHAR(180) NOT NULL,
  category VARCHAR(160) NOT NULL DEFAULT '',
  amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  spent_at DATE NOT NULL DEFAULT (CURRENT_DATE),
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_expenses_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  KEY idx_expenses_tenant (tenant_id),
  KEY idx_expenses_spent_at (tenant_id, spent_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS services (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  name VARCHAR(180) NOT NULL,
  price DECIMAL(12,2) NOT NULL DEFAULT 0,
  duration_min INT NOT NULL DEFAULT 30,
  description TEXT NOT NULL,
  CONSTRAINT fk_services_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  UNIQUE KEY uq_services_tenant_id (tenant_id, id),
  KEY idx_services_tenant (tenant_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS appointments (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  customer_id CHAR(36) NULL,
  service_id CHAR(36) NULL,
  staff_name VARCHAR(180) NOT NULL DEFAULT '',
  scheduled_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  status ENUM('pending','confirmed','done','cancelled') NOT NULL DEFAULT 'pending',
  CONSTRAINT fk_appointments_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  CONSTRAINT fk_appointments_customer_tenant FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_appointments_service_tenant FOREIGN KEY (tenant_id, service_id) REFERENCES services(tenant_id, id) ON DELETE RESTRICT,
  KEY idx_appointments_tenant (tenant_id),
  KEY idx_appointments_scheduled (tenant_id, scheduled_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS courses (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  title VARCHAR(180) NOT NULL,
  subject VARCHAR(180) NOT NULL DEFAULT '',
  teacher_name VARCHAR(180) NOT NULL DEFAULT '',
  description TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_courses_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  KEY idx_courses_tenant (tenant_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS students (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  full_name VARCHAR(180) NOT NULL,
  email VARCHAR(320) NOT NULL DEFAULT '',
  class_name VARCHAR(120) NOT NULL DEFAULT '',
  parent_name VARCHAR(180) NOT NULL DEFAULT '',
  parent_phone VARCHAR(80) NOT NULL DEFAULT '',
  medical_notes TEXT NOT NULL,
  status ENUM('active','inactive') NOT NULL DEFAULT 'active',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_students_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  KEY idx_students_tenant (tenant_id),
  KEY idx_students_class (tenant_id, class_name)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS teachers (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  full_name VARCHAR(180) NOT NULL,
  email VARCHAR(320) NOT NULL DEFAULT '',
  subject VARCHAR(180) NOT NULL DEFAULT '',
  phone VARCHAR(80) NOT NULL DEFAULT '',
  CONSTRAINT fk_teachers_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  KEY idx_teachers_tenant (tenant_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS exams (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  title VARCHAR(180) NOT NULL,
  subject VARCHAR(180) NOT NULL DEFAULT '',
  duration_min INT NOT NULL DEFAULT 60,
  status ENUM('draft','published') NOT NULL DEFAULT 'draft',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_exams_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  UNIQUE KEY uq_exams_tenant_id (tenant_id, id),
  KEY idx_exams_tenant (tenant_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS exam_questions (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  exam_id CHAR(36) NOT NULL,
  question_text TEXT NOT NULL,
  options JSON NOT NULL DEFAULT (JSON_ARRAY()),
  correct_index INT NOT NULL DEFAULT 0,
  explanation TEXT NOT NULL,
  CONSTRAINT fk_exam_questions_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  CONSTRAINT fk_exam_questions_exam_tenant FOREIGN KEY (tenant_id, exam_id) REFERENCES exams(tenant_id, id) ON DELETE CASCADE,
  KEY idx_exam_questions_exam (exam_id),
  KEY idx_exam_questions_tenant (tenant_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS attendance (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  person_name VARCHAR(180) NOT NULL,
  person_type ENUM('student','employee','child') NOT NULL DEFAULT 'student',
  att_date DATE NOT NULL DEFAULT (CURRENT_DATE),
  status ENUM('present','absent','late') NOT NULL DEFAULT 'present',
  CONSTRAINT fk_attendance_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  KEY idx_attendance_tenant (tenant_id),
  KEY idx_attendance_date (tenant_id, att_date)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS notifications (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NULL,
  title VARCHAR(180) NOT NULL,
  message TEXT NOT NULL,
  level ENUM('info','warning','success','error') NOT NULL DEFAULT 'info',
  read_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_notifications_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  KEY idx_notifications_tenant_created (tenant_id, created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS audit_logs (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NULL,
  user_id CHAR(36) NULL,
  action VARCHAR(180) NOT NULL,
  entity VARCHAR(180) NOT NULL DEFAULT '',
  details JSON NOT NULL DEFAULT (JSON_OBJECT()),
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_audit_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE SET NULL,
  KEY idx_audit_tenant_created (tenant_id, created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS announcements (
  id CHAR(36) PRIMARY KEY,
  title VARCHAR(180) NOT NULL,
  body TEXT NOT NULL,
  level ENUM('info','warning','success') NOT NULL DEFAULT 'info',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_announcements_created (created_at)
) ENGINE=InnoDB;
