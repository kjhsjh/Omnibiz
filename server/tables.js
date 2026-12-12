const definition = (columns, options = {}) => ({
  columns: new Set(columns.split(/\s+/).filter(Boolean)),
  json: new Set(options.json ?? []),
  booleans: new Set(options.booleans ?? []),
  scope: options.scope ?? 'tenant',
  module: options.module ?? null,
  readOnly: options.readOnly ?? false,
});

export const TABLES = {
  profiles: definition('id full_name email locale is_super_admin created_at', {
    scope: 'profiles', booleans: ['is_super_admin'],
  }),
  business_categories: definition('id key name description icon config created_at', {
    scope: 'catalog', json: ['config'],
  }),
  platform_modules: definition('id key name description icon is_core', {
    scope: 'catalog', booleans: ['is_core'],
  }),
  subscription_plans: definition('id name description monthly_price annual_price max_employees max_branches is_active sort_order', {
    scope: 'catalog', booleans: ['is_active'],
  }),
  tenants: definition('id name slug category_id plan_id owner_id owner_email status branding settings created_at', {
    scope: 'tenants', json: ['branding', 'settings'],
  }),
  roles: definition('id tenant_id key name permissions is_system created_at', {
    scope: 'roles', json: ['permissions'], booleans: ['is_system'],
  }),
  tenant_users: definition('id tenant_id user_id role_id status created_at', { scope: 'tenant_users' }),
  tenant_modules: definition('id tenant_id module_key enabled', { scope: 'tenant_modules', booleans: ['enabled'] }),
  branches: definition('id tenant_id name address city phone created_at', { module: 'branches' }),
  product_categories: definition('id tenant_id name', { module: 'products' }),
  products: definition('id tenant_id name sku category price cost stock low_stock_threshold unit created_at', { module: 'products' }),
  suppliers: definition('id tenant_id name phone email address', { module: 'suppliers' }),
  customers: definition('id tenant_id name email phone loyalty_points created_at', { module: 'customers' }),
  orders: definition('id tenant_id customer_id reference status total created_at', { module: 'orders' }),
  order_items: definition('id tenant_id order_id product_id quantity unit_price', { module: 'orders' }),
  invoices: definition('id tenant_id customer_id number amount status due_date created_at', { module: 'invoices' }),
  payments: definition('id tenant_id invoice_id amount method created_at', { module: 'payments' }),
  expenses: definition('id tenant_id label category amount spent_at created_at', { module: 'expenses' }),
  services: definition('id tenant_id name price duration_min description', { module: 'services' }),
  appointments: definition('id tenant_id customer_id service_id staff_name scheduled_at status', { module: 'appointments' }),
  courses: definition('id tenant_id title subject teacher_name description created_at', { module: 'courses' }),
  students: definition('id tenant_id full_name email class_name parent_name parent_phone medical_notes status created_at', { module: 'students' }),
  teachers: definition('id tenant_id full_name email subject phone', { module: 'teachers' }),
  exams: definition('id tenant_id title subject duration_min status created_at', { module: 'exams' }),
  exam_questions: definition('id tenant_id exam_id question_text options correct_index explanation', { module: 'exams', json: ['options'] }),
  attendance: definition('id tenant_id person_name person_type att_date status', { module: 'attendance' }),
  // Écrite uniquement par POST /api/pos/checkout (transaction atomique) : lecture seule via l’API générique.
  pos_sales: definition('id tenant_id seq receipt_no invoice_id order_id customer_id customer_name cashier_id cashier_name payment_method tax_rate tax_amount total amount_tendered change_due line_items created_at', {
    module: 'orders', json: ['line_items'], readOnly: true,
  }),
  notifications: definition('id tenant_id title message level read_at created_at', { scope: 'notifications' }),
  audit_logs: definition('id tenant_id user_id action entity details created_at', { scope: 'audit_logs', json: ['details'] }),
  announcements: definition('id title body level created_at', { scope: 'announcements' }),
};

export const RELATIONS = {
  tenant_users: {
    roles: { table: 'roles', local: 'role_id', foreign: 'id' },
    profiles: { table: 'profiles', local: 'user_id', foreign: 'id' },
  },
  tenants: {
    business_categories: { table: 'business_categories', local: 'category_id', foreign: 'id' },
  },
};

export function quoteIdentifier(identifier) {
  return `\`${String(identifier).replaceAll('`', '``')}\``;
}
