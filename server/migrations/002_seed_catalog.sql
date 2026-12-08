INSERT INTO platform_modules (id, `key`, name, description, icon, is_core) VALUES
(UUID(),'dashboard','Tableau de bord','Vue d’ensemble et statistiques','LayoutDashboard',TRUE),
(UUID(),'pos','Caisse / POS','Encaissement rapide en magasin','ShoppingCart',FALSE),
(UUID(),'products','Produits','Catalogue produits et articles','Package',FALSE),
(UUID(),'inventory','Stock','Gestion du stock et alertes','Boxes',FALSE),
(UUID(),'suppliers','Fournisseurs','Gestion des fournisseurs','Truck',FALSE),
(UUID(),'orders','Commandes','Suivi des commandes','ClipboardList',FALSE),
(UUID(),'invoices','Factures','Facturation et relances','FileText',FALSE),
(UUID(),'payments','Paiements','Encaissements et règlements','CreditCard',FALSE),
(UUID(),'expenses','Dépenses','Charges et dépenses','Wallet',FALSE),
(UUID(),'customers','Clients','Base clients et fidélité','Users',FALSE),
(UUID(),'appointments','Rendez-vous','Planification et agenda','CalendarDays',FALSE),
(UUID(),'services','Services','Catalogue de prestations','Sparkles',FALSE),
(UUID(),'tables','Tables','Plan de salle et tables','UtensilsCrossed',FALSE),
(UUID(),'kitchen','Cuisine','Tickets de cuisine et préparation','ChefHat',FALSE),
(UUID(),'courses','Cours','Cours et matières','BookOpen',FALSE),
(UUID(),'students','Élèves','Gestion des élèves','GraduationCap',FALSE),
(UUID(),'teachers','Enseignants','Corps enseignant','Presentation',FALSE),
(UUID(),'exams','Examens & QCM','Examens, quiz et simulations','ClipboardCheck',FALSE),
(UUID(),'attendance','Présences','Suivi des présences','UserCheck',FALSE),
(UUID(),'branches','Branches','Sites et succursales','Building2',FALSE),
(UUID(),'employees','Employés','Équipe et permissions','UserCog',FALSE),
(UUID(),'reports','Rapports','Rapports et analyses','BarChart3',FALSE),
(UUID(),'settings','Paramètres','Configuration de l’espace','Settings',TRUE)
ON DUPLICATE KEY UPDATE name=VALUES(name), description=VALUES(description), icon=VALUES(icon), is_core=VALUES(is_core);

INSERT INTO business_categories (id, `key`, name, description, icon, config) VALUES
(UUID(),'retail','Commerce de détail','Magasins, supermarchés, pharmacies, boutiques','Store',JSON_OBJECT('modules',JSON_ARRAY('dashboard','pos','products','inventory','suppliers','orders','invoices','payments','expenses','customers','branches','employees','reports','settings'))),
(UUID(),'restaurant','Restaurant & Café','Restaurants, cafés, fast-food, livraison','UtensilsCrossed',JSON_OBJECT('modules',JSON_ARRAY('dashboard','tables','kitchen','products','orders','invoices','payments','expenses','customers','employees','reports','settings'))),
(UUID(),'education','Éducation & Formation','Écoles, centres de formation, académies','GraduationCap',JSON_OBJECT('modules',JSON_ARRAY('dashboard','courses','students','teachers','exams','attendance','invoices','payments','expenses','employees','reports','settings'))),
(UUID(),'exam_prep','Préparation aux examens','Concours, QCM, baccalauréat, médecine','ClipboardCheck',JSON_OBJECT('modules',JSON_ARRAY('dashboard','courses','students','exams','attendance','payments','expenses','employees','reports','settings'))),
(UUID(),'beauty_fitness','Beauté & Fitness','Salons de coiffure, spas, salles de sport','Sparkles',JSON_OBJECT('modules',JSON_ARRAY('dashboard','services','appointments','customers','invoices','payments','expenses','employees','reports','settings'))),
(UUID(),'nursery','Crèche & Maternelle','Garderies et écoles maternelles','Baby',JSON_OBJECT('modules',JSON_ARRAY('dashboard','students','attendance','invoices','payments','expenses','employees','reports','settings'))),
(UUID(),'services','Services professionnels','Réparation, consulting, immobilier, freelances','Briefcase',JSON_OBJECT('modules',JSON_ARRAY('dashboard','services','appointments','customers','invoices','payments','expenses','branches','employees','reports','settings')))
ON DUPLICATE KEY UPDATE name=VALUES(name), description=VALUES(description), icon=VALUES(icon), config=VALUES(config);

INSERT INTO subscription_plans (id, name, description, monthly_price, annual_price, max_employees, max_branches, is_active, sort_order) VALUES
(UUID(),'Gratuit','Pour découvrir la plateforme',0,0,3,1,TRUE,1),
(UUID(),'Starter','Petites structures',29,290,10,2,TRUE,2),
(UUID(),'Professionnel','PME en croissance',79,790,30,5,TRUE,3),
(UUID(),'Business','Multi-sites',149,1490,100,15,TRUE,4),
(UUID(),'Enterprise','Grandes organisations',299,2990,1000,100,TRUE,5)
ON DUPLICATE KEY UPDATE description=VALUES(description), monthly_price=VALUES(monthly_price), annual_price=VALUES(annual_price), max_employees=VALUES(max_employees), max_branches=VALUES(max_branches), is_active=VALUES(is_active), sort_order=VALUES(sort_order);

INSERT INTO roles (id, tenant_id, `key`, name, permissions, is_system)
SELECT UUID(), NULL, seed.role_key, seed.role_name, seed.permission_list, TRUE
FROM (
  SELECT 'super_admin' AS role_key, 'Super Admin' AS role_name, JSON_ARRAY('*') AS permission_list UNION ALL
  SELECT 'owner', 'Propriétaire', JSON_ARRAY('*') UNION ALL
  SELECT 'manager', 'Directeur', JSON_ARRAY('dashboard.view','*.view','*.edit','*.create') UNION ALL
  SELECT 'accountant', 'Comptable', JSON_ARRAY('dashboard.view','invoices.*','payments.*','expenses.*','reports.*') UNION ALL
  SELECT 'sales', 'Responsable ventes', JSON_ARRAY('dashboard.view','orders.*','customers.*','products.view') UNION ALL
  SELECT 'employee', 'Employé', JSON_ARRAY('dashboard.view','orders.view','orders.create','products.view') UNION ALL
  SELECT 'teacher', 'Enseignant', JSON_ARRAY('dashboard.view','courses.*','students.view','exams.*','attendance.*') UNION ALL
  SELECT 'student', 'Élève', JSON_ARRAY('courses.view','exams.view') UNION ALL
  SELECT 'customer', 'Client', JSON_ARRAY('orders.view')
) AS seed
WHERE NOT EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id IS NULL AND r.`key`=seed.role_key);

INSERT INTO announcements (id, title, body, level)
SELECT UUID(), 'Bienvenue sur Omnibiz', 'Configurez votre premier espace de travail après votre inscription.', 'success'
WHERE NOT EXISTS (SELECT 1 FROM announcements WHERE title='Bienvenue sur Omnibiz');
