CREATE TABLE IF NOT EXISTS pos_sales (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  seq INT UNSIGNED NOT NULL,
  receipt_no VARCHAR(40) NOT NULL,
  client_ref VARCHAR(64) NULL,
  invoice_id CHAR(36) NULL,
  order_id CHAR(36) NULL,
  customer_id CHAR(36) NULL,
  customer_name VARCHAR(180) NOT NULL DEFAULT '',
  cashier_id CHAR(36) NULL,
  cashier_name VARCHAR(180) NOT NULL DEFAULT '',
  payment_method VARCHAR(80) NOT NULL DEFAULT 'cash',
  tax_rate DECIMAL(5,2) NOT NULL DEFAULT 0,
  tax_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  total DECIMAL(12,2) NOT NULL DEFAULT 0,
  amount_tendered DECIMAL(12,2) NOT NULL DEFAULT 0,
  change_due DECIMAL(12,2) NOT NULL DEFAULT 0,
  line_items JSON NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_pos_sales_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  UNIQUE KEY uq_pos_sales_seq (tenant_id, seq),
  UNIQUE KEY uq_pos_sales_client_ref (tenant_id, client_ref),
  KEY idx_pos_sales_created (tenant_id, created_at)
) ENGINE=InnoDB;

UPDATE business_categories
   SET config = JSON_ARRAY_INSERT(config, '$.modules[1]', 'pos')
 WHERE JSON_CONTAINS(JSON_EXTRACT(config, '$.modules'), JSON_QUOTE('pos')) = 0;
