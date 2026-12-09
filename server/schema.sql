CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) NOT NULL PRIMARY KEY,
  full_name VARCHAR(160) NOT NULL DEFAULT '',
  email VARCHAR(255) NOT NULL,
  locale VARCHAR(8) NOT NULL DEFAULT 'fr',
  is_super_admin BOOLEAN NOT NULL DEFAULT FALSE,
  password_hash VARCHAR(255) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY users_email_unique (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sessions (
  token_hash CHAR(64) NOT NULL PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  expires_at DATETIME NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT sessions_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  KEY sessions_user_idx (user_id),
  KEY sessions_expiry_idx (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS business_categories (
  id CHAR(36) NOT NULL PRIMARY KEY,
  `key` VARCHAR(80) NOT NULL,
  name VARCHAR(160) NOT NULL,
  description TEXT NOT NULL,
  icon VARCHAR(80) NOT NULL DEFAULT 'Store',
  config JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY business_categories_key_unique (`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS platform_modules (
  id CHAR(36) NOT NULL PRIMARY KEY,
  `key` VARCHAR(80) NOT NULL,
  name VARCHAR(160) NOT NULL,
  description TEXT NOT NULL,
  icon VARCHAR(80) NOT NULL DEFAULT 'LayoutGrid',
  is_core BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE KEY platform_modules_key_unique (`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS subscription_plans (
  id CHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  description TEXT NOT NULL,
  monthly_price DECIMAL(12,2) NOT NULL DEFAULT 0,
  annual_price DECIMAL(12,2) NOT NULL DEFAULT 0,
  max_employees INT NOT NULL DEFAULT 3,
  max_branches INT NOT NULL DEFAULT 1,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INT NOT NULL DEFAULT 0,
  UNIQUE KEY subscription_plans_name_unique (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tenants (
  id CHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  slug VARCHAR(180) NOT NULL,
  category_id CHAR(36) NULL,
  plan_id CHAR(36) NULL,
  owner_id CHAR(36) NULL,
  owner_email VARCHAR(255) NOT NULL DEFAULT '',
  status ENUM('active','suspended','pending') NOT NULL DEFAULT 'active',
  branding JSON NOT NULL,
  settings JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY tenants_slug_unique (slug),
  KEY tenants_owner_idx (owner_id),
  CONSTRAINT tenants_category_fk FOREIGN KEY (category_id) REFERENCES business_categories(id) ON DELETE SET NULL,
  CONSTRAINT tenants_plan_fk FOREIGN KEY (plan_id) REFERENCES subscription_plans(id) ON DELETE SET NULL,
  CONSTRAINT tenants_owner_fk FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tenant_modules (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  module_key VARCHAR(80) NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE KEY tenant_modules_unique (tenant_id, module_key),
  CONSTRAINT tenant_modules_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS roles (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NULL,
  `key` VARCHAR(80) NOT NULL,
  name VARCHAR(120) NOT NULL,
  permissions JSON NOT NULL,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY roles_scope_key_unique (tenant_id, `key`),
  KEY roles_tenant_idx (tenant_id),
  CONSTRAINT roles_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tenant_users (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  role_id CHAR(36) NULL,
  status ENUM('active','invited','suspended') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY tenant_users_unique (tenant_id, user_id),
  KEY tenant_users_user_idx (user_id),
  CONSTRAINT tenant_users_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  CONSTRAINT tenant_users_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT tenant_users_role_fk FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS branches (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  name VARCHAR(160) NOT NULL,
  address VARCHAR(255) NOT NULL DEFAULT '',
  city VARCHAR(120) NOT NULL DEFAULT '',
  phone VARCHAR(80) NOT NULL DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY branches_tenant_idx (tenant_id),
  CONSTRAINT branches_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS product_categories (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  name VARCHAR(160) NOT NULL,
  KEY product_categories_tenant_idx (tenant_id),
  CONSTRAINT product_categories_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS products (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  name VARCHAR(160) NOT NULL,
  sku VARCHAR(120) NOT NULL DEFAULT '',
  category VARCHAR(160) NOT NULL DEFAULT '',
  price DECIMAL(12,2) NOT NULL DEFAULT 0,
  cost DECIMAL(12,2) NOT NULL DEFAULT 0,
  stock INT NOT NULL DEFAULT 0,
  low_stock_threshold INT NOT NULL DEFAULT 5,
  unit VARCHAR(40) NOT NULL DEFAULT 'pcs',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY products_tenant_idx (tenant_id),
  CONSTRAINT products_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS suppliers (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  name VARCHAR(160) NOT NULL,
  phone VARCHAR(80) NOT NULL DEFAULT '',
  email VARCHAR(255) NOT NULL DEFAULT '',
  address VARCHAR(255) NOT NULL DEFAULT '',
  KEY suppliers_tenant_idx (tenant_id),
  CONSTRAINT suppliers_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS customers (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  name VARCHAR(160) NOT NULL,
  email VARCHAR(255) NOT NULL DEFAULT '',
  phone VARCHAR(80) NOT NULL DEFAULT '',
  loyalty_points INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY customers_tenant_idx (tenant_id),
  CONSTRAINT customers_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS orders (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  customer_id CHAR(36) NULL,
  reference VARCHAR(120) NOT NULL DEFAULT '',
  status ENUM('pending','confirmed','delivered','cancelled') NOT NULL DEFAULT 'pending',
  total DECIMAL(12,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY orders_tenant_idx (tenant_id),
  CONSTRAINT orders_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  CONSTRAINT orders_customer_fk FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS order_items (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  order_id CHAR(36) NOT NULL,
  product_id CHAR(36) NULL,
  quantity INT NOT NULL DEFAULT 1,
  unit_price DECIMAL(12,2) NOT NULL DEFAULT 0,
  KEY order_items_tenant_idx (tenant_id),
  CONSTRAINT order_items_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  CONSTRAINT order_items_order_fk FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT order_items_product_fk FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS invoices (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  customer_id CHAR(36) NULL,
  number VARCHAR(120) NOT NULL DEFAULT '',
  amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  status ENUM('draft','sent','paid','overdue') NOT NULL DEFAULT 'draft',
  due_date DATE NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY invoices_tenant_idx (tenant_id),
  CONSTRAINT invoices_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  CONSTRAINT invoices_customer_fk FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payments (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  invoice_id CHAR(36) NULL,
  amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  method ENUM('cash','card','transfer') NOT NULL DEFAULT 'cash',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY payments_tenant_idx (tenant_id),
  CONSTRAINT payments_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  CONSTRAINT payments_invoice_fk FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS expenses (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  label VARCHAR(160) NOT NULL,
  category VARCHAR(160) NOT NULL DEFAULT '',
  amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  spent_at DATE NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY expenses_tenant_idx (tenant_id),
  CONSTRAINT expenses_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS services (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  name VARCHAR(160) NOT NULL,
  price DECIMAL(12,2) NOT NULL DEFAULT 0,
  duration_min INT NOT NULL DEFAULT 30,
  description TEXT NOT NULL,
  KEY services_tenant_idx (tenant_id),
  CONSTRAINT services_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS appointments (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  customer_id CHAR(36) NULL,
  service_id CHAR(36) NULL,
  staff_name VARCHAR(160) NOT NULL DEFAULT '',
  scheduled_at DATETIME NOT NULL,
  status ENUM('pending','confirmed','done','cancelled') NOT NULL DEFAULT 'pending',
  KEY appointments_tenant_idx (tenant_id),
  CONSTRAINT appointments_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  CONSTRAINT appointments_customer_fk FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
  CONSTRAINT appointments_service_fk FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS courses (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  title VARCHAR(160) NOT NULL,
  subject VARCHAR(160) NOT NULL DEFAULT '',
  teacher_name VARCHAR(160) NOT NULL DEFAULT '',
  description TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY courses_tenant_idx (tenant_id),
  CONSTRAINT courses_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS students (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  full_name VARCHAR(160) NOT NULL,
  email VARCHAR(255) NOT NULL DEFAULT '',
  class_name VARCHAR(120) NOT NULL DEFAULT '',
  parent_name VARCHAR(160) NOT NULL DEFAULT '',
  parent_phone VARCHAR(80) NOT NULL DEFAULT '',
  medical_notes TEXT NOT NULL,
  status ENUM('active','inactive') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY students_tenant_idx (tenant_id),
  CONSTRAINT students_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS teachers (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  full_name VARCHAR(160) NOT NULL,
  email VARCHAR(255) NOT NULL DEFAULT '',
  subject VARCHAR(160) NOT NULL DEFAULT '',
  phone VARCHAR(80) NOT NULL DEFAULT '',
  KEY teachers_tenant_idx (tenant_id),
  CONSTRAINT teachers_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS exams (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  title VARCHAR(160) NOT NULL,
  subject VARCHAR(160) NOT NULL DEFAULT '',
  duration_min INT NOT NULL DEFAULT 60,
  status ENUM('draft','published') NOT NULL DEFAULT 'draft',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY exams_tenant_idx (tenant_id),
  CONSTRAINT exams_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS exam_questions (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  exam_id CHAR(36) NOT NULL,
  question_text TEXT NOT NULL,
  options JSON NOT NULL,
  correct_index INT NOT NULL DEFAULT 0,
  explanation TEXT NOT NULL,
  KEY exam_questions_tenant_idx (tenant_id),
  CONSTRAINT exam_questions_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  CONSTRAINT exam_questions_exam_fk FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS attendance (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  person_name VARCHAR(160) NOT NULL,
  person_type ENUM('student','employee','child') NOT NULL DEFAULT 'student',
  att_date DATE NOT NULL,
  status ENUM('present','absent','late') NOT NULL DEFAULT 'present',
  KEY attendance_tenant_idx (tenant_id),
  CONSTRAINT attendance_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notifications (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NULL,
  title VARCHAR(160) NOT NULL,
  message TEXT NOT NULL,
  level ENUM('info','warning','success','error') NOT NULL DEFAULT 'info',
  read_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY notifications_tenant_idx (tenant_id),
  CONSTRAINT notifications_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_logs (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NULL,
  user_id CHAR(36) NULL,
  action VARCHAR(120) NOT NULL,
  entity VARCHAR(120) NOT NULL DEFAULT '',
  details JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY audit_logs_tenant_idx (tenant_id),
  CONSTRAINT audit_logs_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  CONSTRAINT audit_logs_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS announcements (
  id CHAR(36) NOT NULL PRIMARY KEY,
  title VARCHAR(160) NOT NULL,
  body TEXT NOT NULL,
  level ENUM('info','warning','success') NOT NULL DEFAULT 'info',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO business_categories (id, `key`, name, description, icon, config) VALUES
('00000000-0000-4000-8000-000000000001', 'retail', 'Commerce & Vente', 'Boutiques, magasins et commerce général', 'Store', '{"modules":["dashboard","pos","products","inventory","suppliers","orders","invoices","payments","expenses","customers","branches"]}'),
('00000000-0000-4000-8000-000000000002', 'restaurant', 'Restaurant & Alimentation', 'Restaurants, cafés et services de restauration', 'UtensilsCrossed', '{"modules":["dashboard","pos","products","inventory","orders","invoices","payments","expenses","customers","tables","kitchen"]}'),
('00000000-0000-4000-8000-000000000003', 'education', 'Éducation & Formation', 'Écoles, centres de formation et cours particuliers', 'GraduationCap', '{"modules":["dashboard","courses","students","teachers","exams","attendance","expenses","branches"]}'),
('00000000-0000-4000-8000-000000000004', 'medical', 'Santé', 'Cabinets et centres de santé', 'Stethoscope', '{"modules":["dashboard","pos","customers","appointments","services","invoices","payments","expenses"]}'),
('00000000-0000-4000-8000-000000000005', 'beauty', 'Beauté & Fitness', 'Spas, salons et instituts de beauté', 'Sparkles', '{"modules":["dashboard","pos","customers","appointments","services","invoices","payments","expenses"]}')
;

INSERT IGNORE INTO platform_modules (id, `key`, name, description, icon, is_core) VALUES
('00000000-0000-4000-8100-000000000001', 'dashboard', 'Vue générale', 'Indicateurs de votre entreprise', 'LayoutDashboard', TRUE),
('00000000-0000-4000-8100-000000000002', 'pos', 'Point de vente', 'Ventes rapides et caisse', 'ShoppingCart', FALSE),
('00000000-0000-4000-8100-000000000003', 'products', 'Produits', 'Catalogue des produits', 'Package', FALSE),
('00000000-0000-4000-8100-000000000004', 'inventory', 'Stock', 'Suivi des stocks', 'Boxes', FALSE),
('00000000-0000-4000-8100-000000000005', 'suppliers', 'Fournisseurs', 'Gestion des fournisseurs', 'Truck', FALSE),
('00000000-0000-4000-8100-000000000006', 'orders', 'Commandes', 'Suivi des commandes', 'ClipboardList', FALSE),
('00000000-0000-4000-8100-000000000007', 'invoices', 'Factures', 'Facturation clients', 'FileText', FALSE),
('00000000-0000-4000-8100-000000000008', 'payments', 'Paiements', 'Suivi des paiements', 'CreditCard', FALSE),
('00000000-0000-4000-8100-000000000009', 'expenses', 'Dépenses', 'Suivi des charges', 'Wallet', FALSE),
('00000000-0000-4000-8100-000000000010', 'customers', 'Clients', 'Fichier clients', 'Users', FALSE),
('00000000-0000-4000-8100-000000000011', 'appointments', 'Rendez-vous', 'Agenda et rendez-vous', 'CalendarDays', FALSE),
('00000000-0000-4000-8100-000000000012', 'services', 'Services', 'Catalogue de services', 'Sparkles', FALSE),
('00000000-0000-4000-8100-000000000013', 'tables', 'Tables', 'Plan de salle', 'UtensilsCrossed', FALSE),
('00000000-0000-4000-8100-000000000014', 'kitchen', 'Cuisine', 'Préparation des commandes', 'ChefHat', FALSE),
('00000000-0000-4000-8100-000000000015', 'courses', 'Cours', 'Gestion des cours', 'BookOpen', FALSE),
('00000000-0000-4000-8100-000000000016', 'students', 'Élèves', 'Gestion des élèves', 'GraduationCap', FALSE),
('00000000-0000-4000-8100-000000000017', 'teachers', 'Enseignants', 'Gestion des enseignants', 'Presentation', FALSE),
('00000000-0000-4000-8100-000000000018', 'exams', 'Examens', 'Évaluations et examens', 'ClipboardCheck', FALSE),
('00000000-0000-4000-8100-000000000019', 'attendance', 'Présences', 'Suivi des présences', 'UserCheck', FALSE),
('00000000-0000-4000-8100-000000000020', 'branches', 'Branches', 'Sites et agences', 'Building2', FALSE),
('00000000-0000-4000-8100-000000000021', 'employees', 'Employés', 'Équipe de l’entreprise', 'UserCog', FALSE),
('00000000-0000-4000-8100-000000000022', 'reports', 'Rapports', 'Analyses et rapports', 'BarChart3', FALSE),
('00000000-0000-4000-8100-000000000023', 'settings', 'Paramètres', 'Paramètres de l’espace', 'Settings', FALSE)
;

INSERT IGNORE INTO subscription_plans (id, name, description, monthly_price, annual_price, max_employees, max_branches, is_active, sort_order) VALUES
('00000000-0000-4000-8200-000000000001', 'Gratuit', 'Pour démarrer', 0, 0, 3, 1, TRUE, 1),
('00000000-0000-4000-8200-000000000002', 'Essentiel', 'Pour les petites équipes', 19, 190, 10, 2, TRUE, 2),
('00000000-0000-4000-8200-000000000003', 'Professionnel', 'Pour les entreprises en croissance', 49, 490, 30, 5, TRUE, 3),
('00000000-0000-4000-8200-000000000004', 'Business', 'Pour les équipes avancées', 99, 990, 100, 15, TRUE, 4),
('00000000-0000-4000-8200-000000000005', 'Enterprise', 'Pour les grandes organisations', 249, 2490, 500, 50, TRUE, 5)
;

INSERT IGNORE INTO roles (id, tenant_id, `key`, name, permissions, is_system) VALUES
('00000000-0000-4000-8300-000000000001', NULL, 'owner', 'Propriétaire', '["*"]', TRUE),
('00000000-0000-4000-8300-000000000002', NULL, 'manager', 'Directeur', '["read","write"]', TRUE),
('00000000-0000-4000-8300-000000000003', NULL, 'accountant', 'Comptable', '["finance"]', TRUE),
('00000000-0000-4000-8300-000000000004', NULL, 'sales', 'Responsable ventes', '["sales"]', TRUE),
('00000000-0000-4000-8300-000000000005', NULL, 'employee', 'Employé', '["read"]', TRUE),
('00000000-0000-4000-8300-000000000006', NULL, 'teacher', 'Enseignant', '["education"]', TRUE),
('00000000-0000-4000-8300-000000000007', NULL, 'student', 'Élève', '["student"]', TRUE),
('00000000-0000-4000-8300-000000000008', NULL, 'customer', 'Client', '["customer"]', TRUE),
('00000000-0000-4000-8300-000000000009', NULL, 'super_admin', 'Super Admin', '["platform"]', TRUE)
;
