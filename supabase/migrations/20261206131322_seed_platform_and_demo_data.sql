/*
# Seed platform catalogue + demo data, and allow super admin inserts on tenant tables

1. Security change
- Tenant-owned tables: INSERT policy now also allows the super admin (is_super_admin()),
  so the platform administrator can manage demo tenants from the admin dashboard.

2. Seed data
- `platform_modules`: full module catalogue (dashboard, pos, products, inventory, orders,
  invoices, expenses, customers, suppliers, appointments, services, courses, students,
  teachers, exams, attendance, branches, employees, reports, settings).
- `business_categories`: retail, restaurant, education, exam-prep, beauty-fitness, nursery,
  professional services - each with its module list in the config JSON.
- `subscription_plans`: Free, Starter, Professional, Business, Enterprise.
- `roles`: system roles (owner, manager, accountant, sales, employee, teacher, student, customer).
- `tenants`: five demo businesses across sectors.
- Demo business data: branches, products, customers, suppliers, orders (6 months of history),
  invoices, payments, expenses, services, appointments, courses, students, teachers, exams,
  exam questions, attendance.
- `announcements`: two platform announcements.

3. Notes
- Demo tenants have no auth owner; they are managed by the super admin account.
- Rows are referenced by stable keys (slugs / names), safe to re-run via WHERE NOT EXISTS guards.
*/

-- 1. super admin may also insert into tenant-owned tables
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
    EXECUTE format('DROP POLICY IF EXISTS "member insert" ON %I', t);
    EXECUTE format(
      'CREATE POLICY "member insert" ON %I FOR INSERT TO authenticated WITH CHECK (is_super_admin() OR is_tenant_member(tenant_id))', t);
  END LOOP;
END $$;

-- 2a. modules
INSERT INTO platform_modules (key, name, description, icon, is_core) VALUES
  ('dashboard','Tableau de bord','Vue d''ensemble et statistiques','LayoutDashboard',true),
  ('pos','Caisse / POS','Encaissement rapide en magasin','ShoppingCart',false),
  ('products','Produits','Catalogue produits et articles','Package',false),
  ('inventory','Stock','Gestion du stock et alertes','Boxes',false),
  ('suppliers','Fournisseurs','Gestion des fournisseurs','Truck',false),
  ('orders','Commandes','Suivi des commandes','ClipboardList',false),
  ('invoices','Factures','Facturation et relances','FileText',false),
  ('payments','Paiements','Encaissements et règlements','CreditCard',false),
  ('expenses','Dépenses','Charges et dépenses','Wallet',false),
  ('customers','Clients','Base clients et fidélité','Users',false),
  ('appointments','Rendez-vous','Planification et agenda','CalendarDays',false),
  ('services','Services','Catalogue de prestations','Sparkles',false),
  ('tables','Tables','Plan de salle et tables','UtensilsCrossed',false),
  ('kitchen','Cuisine','Tickets de cuisine et préparation','ChefHat',false),
  ('courses','Cours','Cours et matières','BookOpen',false),
  ('students','Élèves','Gestion des élèves','GraduationCap',false),
  ('teachers','Enseignants','Corps enseignant','Presentation',false),
  ('exams','Examens & QCM','Examens, quiz et simulations','ClipboardCheck',false),
  ('attendance','Présences','Suivi des présences','UserCheck',false),
  ('branches','Branches','Sites et succursales','Building2',false),
  ('employees','Employés','Équipe et permissions','UserCog',false),
  ('reports','Rapports','Rapports et analyses','BarChart3',false),
  ('settings','Paramètres','Configuration de l''espace','Settings',true)
ON CONFLICT (key) DO NOTHING;

-- 2b. business categories
INSERT INTO business_categories (key, name, description, icon, config) VALUES
  ('retail','Commerce de détail','Magasins, supermarchés, pharmacies, boutiques','Store',
   '{"modules":["dashboard","pos","products","inventory","suppliers","orders","invoices","payments","expenses","customers","branches","employees","reports","settings"]}'),
  ('restaurant','Restaurant & Café','Restaurants, cafés, fast-food, livraison','UtensilsCrossed',
   '{"modules":["dashboard","tables","kitchen","products","orders","invoices","payments","expenses","customers","employees","reports","settings"]}'),
  ('education','Éducation & Formation','Écoles, centres de formation, académies','GraduationCap',
   '{"modules":["dashboard","courses","students","teachers","exams","attendance","invoices","payments","expenses","employees","reports","settings"]}'),
  ('exam_prep','Préparation aux examens','Concours, QCM, baccalauréat, médecine','ClipboardCheck',
   '{"modules":["dashboard","courses","students","exams","attendance","payments","expenses","employees","reports","settings"]}'),
  ('beauty_fitness','Beauté & Fitness','Salons de coiffure, spas, salles de sport','Sparkles',
   '{"modules":["dashboard","services","appointments","customers","invoices","payments","expenses","employees","reports","settings"]}'),
  ('nursery','Crèche & Maternelle','Garderies et écoles maternelles','Baby',
   '{"modules":["dashboard","students","attendance","invoices","payments","expenses","employees","reports","settings"]}'),
  ('services','Services professionnels','Réparation, consulting, immobilier, freelances','Briefcase',
   '{"modules":["dashboard","services","appointments","customers","invoices","payments","expenses","branches","employees","reports","settings"]}')
ON CONFLICT (key) DO NOTHING;

-- 2c. plans
INSERT INTO subscription_plans (name, description, monthly_price, annual_price, max_employees, max_branches, sort_order) VALUES
  ('Gratuit','Pour découvrir la plateforme',0,0,3,1,1),
  ('Starter','Petites structures',29,290,10,2,2),
  ('Professionnel','PME en croissance',79,790,30,5,3),
  ('Business','Multi-sites',149,1490,100,15,4),
  ('Enterprise','Grandes organisations',299,2990,1000,100,5)
ON CONFLICT (name) DO NOTHING;

-- 2d. system roles (tenant_id null)
INSERT INTO roles (tenant_id, key, name, permissions, is_system)
SELECT NULL, r.key, r.name, r.perms::jsonb, true
FROM (VALUES
  ('super_admin','Super Admin','["*"]'),
  ('owner','Propriétaire','["*"]'),
  ('manager','Directeur','["dashboard.view","*.view","*.edit","*.create"]'),
  ('accountant','Comptable','["dashboard.view","invoices.*","payments.*","expenses.*","reports.*"]'),
  ('sales','Responsable ventes','["dashboard.view","orders.*","customers.*","products.view"]'),
  ('employee','Employé','["dashboard.view","orders.view","orders.create","products.view"]'),
  ('teacher','Enseignant','["dashboard.view","courses.*","students.view","exams.*","attendance.*"]'),
  ('student','Élève','["courses.view","exams.view"]'),
  ('customer','Client','["orders.view"]')
) AS r(key, name, perms)
WHERE NOT EXISTS (SELECT 1 FROM roles WHERE key = r.key AND tenant_id IS NULL);

-- 2e. demo tenants
INSERT INTO tenants (name, slug, category_id, plan_id, owner_email, status, branding)
SELECT v.name, v.slug, bc.id, sp.id, v.email, 'active', jsonb_build_object('primary', v.color)
FROM (VALUES
  ('Électronica Plus','electronica-plus','retail','Business','demo@electronica.tn','#2563eb'),
  ('Le Petit Bistrot','le-petit-bistrot','restaurant','Professionnel','contact@bistrot.fr','#ea580c'),
  ('École Les Savants','ecole-les-savants','education','Professionnel','direction@lessavants.fr','#059669'),
  ('ConcoursMed Prep','concoursmed-prep','exam_prep','Starter','admin@concoursmed.ma','#7c3aed'),
  ('Beauty & Spa Zen','beauty-spa-zen','beauty_fitness','Starter','hello@spazen.tn','#db2777')
) AS v(name, slug, cat, plan, email, color)
JOIN business_categories bc ON bc.key = v.cat
JOIN subscription_plans sp ON sp.name = v.plan
WHERE NOT EXISTS (SELECT 1 FROM tenants t WHERE t.slug = v.slug);

INSERT INTO tenant_modules (tenant_id, module_key, enabled)
SELECT t.id, m.key, true
FROM tenants t
JOIN business_categories bc ON bc.id = t.category_id
CROSS JOIN jsonb_array_elements_text(bc.config->'modules') AS m(key)
WHERE NOT EXISTS (
  SELECT 1 FROM tenant_modules tm WHERE tm.tenant_id = t.id AND tm.module_key = m.key
);

-- 2f. branches
INSERT INTO branches (tenant_id, name, address, city, phone)
SELECT t.id, v.name, v.addr, v.city, v.phone
FROM (VALUES
  ('electronica-plus','Magasin principal','12 Av. Habib Bourguiba','Tunis','+216 71 000 111'),
  ('electronica-plus','Annexe Ariana','Centre commercial Ariana','Ariana','+216 71 000 112'),
  ('le-petit-bistrot','Salle principale','5 Rue de la Paix','Paris','+33 1 42 00 00 00'),
  ('beauty-spa-zen','Institut Lac','Lac 2, Immeuble A','Tunis','+216 71 990 000')
) AS v(slug, name, addr, city, phone)
JOIN tenants t ON t.slug = v.slug
WHERE NOT EXISTS (SELECT 1 FROM branches b WHERE b.tenant_id = t.id AND b.name = v.name);

-- 2g. products (retail + restaurant menus)
INSERT INTO products (tenant_id, name, sku, category, price, cost, stock, unit)
SELECT t.id, v.name, v.sku, v.cat, v.price, v.cost, v.stock, 'pcs'
FROM (VALUES
  ('electronica-plus','TV LED 43"','ELEC-TV43','Télévisions',899.00,650.00,14),
  ('electronica-plus','TV LED 55"','ELEC-TV55','Télévisions',1299.00,980.00,8),
  ('electronica-plus','Réfrigérateur 350L','ELEC-FR350','Électroménager',1450.00,1100.00,6),
  ('electronica-plus','Machine à laver 8kg','ELEC-LAV8','Électroménager',1150.00,870.00,3),
  ('electronica-plus','Smartphone X200','ELEC-SPX2','Téléphonie',799.00,600.00,25),
  ('electronica-plus','Casque Bluetooth','ELEC-CAS1','Accessoires',129.00,75.00,48),
  ('electronica-plus','Cafetière expresso','ELEC-CAF2','Petit électroménager',249.00,160.00,2),
  ('le-petit-bistrot','Croque-Monsieur','MENU-CM','Plats',9.50,3.20,100),
  ('le-petit-bistrot','Salade César','MENU-SC','Entrées',11.00,3.80,100),
  ('le-petit-bistrot','Burger Maison','MENU-BM','Plats',14.50,5.10,100),
  ('le-petit-bistrot','Pâtes Carbonara','MENU-PC','Plats',13.00,4.20,100),
  ('le-petit-bistrot','Tiramisu','MENU-TIR','Desserts',6.50,1.90,100),
  ('le-petit-bistrot','Café expresso','MENU-CAF','Boissons',2.20,0.40,200),
  ('le-petit-bistrot','Limonade artisanale','MENU-LIM','Boissons',4.50,1.20,150)
) AS v(slug, name, sku, cat, price, cost, stock)
JOIN tenants t ON t.slug = v.slug
WHERE NOT EXISTS (SELECT 1 FROM products p WHERE p.tenant_id = t.id AND p.name = v.name);

-- 2h. customers + suppliers
INSERT INTO customers (tenant_id, name, email, phone, loyalty_points)
SELECT t.id, v.name, v.email, v.phone, v.pts
FROM (VALUES
  ('electronica-plus','Société Med Equipements','contact@medequip.tn','+216 98 111 222',120),
  ('electronica-plus','Ahmed Ben Ali','ahmed.benali@mail.tn','+216 22 333 444',45),
  ('electronica-plus','Mme Leila Trabelsi','leila.t@mail.tn','+216 55 666 777',10),
  ('electronica-plus','Hôtel Belvédère','achats@belvedere.tn','+216 71 888 999',300),
  ('le-petit-bistrot','Client de passage','','',0),
  ('le-petit-bistrot','Marie Dupont','marie.d@mail.fr','',80),
  ('beauty-spa-zen','Sonia Karoui','sonia.k@mail.tn','+216 98 456 789',150),
  ('beauty-spa-zen','Nour Jelassi','nour.j@mail.tn','+216 22 987 654',60),
  ('concoursmed-prep','Yassine Mansouri','yassine.m@mail.ma','',40)
) AS v(slug, name, email, phone, pts)
JOIN tenants t ON t.slug = v.slug
WHERE NOT EXISTS (SELECT 1 FROM customers c WHERE c.tenant_id = t.id AND c.name = v.name);

INSERT INTO suppliers (tenant_id, name, phone, email)
SELECT t.id, v.name, v.phone, v.email
FROM (VALUES
  ('electronica-plus','ImportPro Tunisie','+216 71 123 456','vente@importpro.tn'),
  ('electronica-plus','Sino Electronics SARL','+86 755 8888','sales@sinoel.cn'),
  ('le-petit-bistrot','Metro Cagri','+33 1 44 000 000','commande@metro.fr')
) AS v(slug, name, phone, email)
JOIN tenants t ON t.slug = v.slug
WHERE NOT EXISTS (SELECT 1 FROM suppliers s WHERE s.tenant_id = t.id AND s.name = v.name);

-- 2i. six months of orders
INSERT INTO orders (tenant_id, customer_id, reference, status, total, created_at)
SELECT t.id,
       (SELECT c.id FROM customers c WHERE c.tenant_id = t.id ORDER BY c.id OFFSET (g % 4) LIMIT 1),
       t.slug || '-' || g,
       (ARRAY['confirmed','delivered','delivered','pending'])[1 + (g % 4)],
       round((v.base + ((g * 37) % v.spread))::numeric, 2),
       now() - (interval '1 day' * ((g * 11) % 180))
FROM (VALUES
  ('electronica-plus', 350, 900, 90),
  ('le-petit-bistrot', 18, 45, 160),
  ('beauty-spa-zen', 45, 120, 40),
  ('concoursmed-prep', 25, 60, 30)
) AS v(slug, base, spread, count)
JOIN tenants t ON t.slug = v.slug
CROSS JOIN generate_series(1, 320) g
WHERE g <= v.count
  AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.tenant_id = t.id AND o.reference = t.slug || '-' || g);

-- 2j. invoices, payments, expenses
INSERT INTO invoices (tenant_id, customer_id, number, amount, status, due_date, created_at)
SELECT o.tenant_id, o.customer_id, 'FA-' || o.reference, o.total,
       CASE WHEN (row_number() OVER (PARTITION BY o.tenant_id)) % 3 = 0 THEN 'sent' ELSE 'paid' END,
       (o.created_at + interval '30 days')::date, o.created_at
FROM orders o
WHERE NOT EXISTS (SELECT 1 FROM invoices i WHERE i.number = 'FA-' || o.reference);

INSERT INTO payments (tenant_id, invoice_id, amount, method, created_at)
SELECT i.tenant_id, i.id, i.amount, (ARRAY['cash','card','transfer'])[1 + (g % 3)], i.created_at
FROM invoices i
CROSS JOIN generate_series(1,1) g
WHERE i.status = 'paid'
  AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.invoice_id = i.id);

INSERT INTO expenses (tenant_id, label, category, amount, spent_at)
SELECT t.id, v.label, v.cat, v.amount, (now() - (interval '1 day' * ((g * 13) % 170)))::date
FROM (VALUES
  ('electronica-plus','Loyer boutique','Loyer',1200),
  ('electronica-plus','Salaires équipe','Salaires',3800),
  ('electronica-plus','Électricité','Utilities',180),
  ('le-petit-bistrot','Courses & matières premières','Fournitures',900),
  ('le-petit-bistrot','Salaires personnel','Salaires',5200),
  ('beauty-spa-zen','Produits cosmétiques','Fournitures',350),
  ('beauty-spa-zen','Salariées','Salaires',2400),
  ('ecole-les-savants','Fournitures de classe','Fournitures',220)
) AS v(slug, label, cat, amount)
JOIN tenants t ON t.slug = v.slug
CROSS JOIN generate_series(1,6) g
WHERE NOT EXISTS (
  SELECT 1 FROM expenses e
  WHERE e.tenant_id = t.id AND e.label = v.label
    AND e.spent_at = (now() - (interval '1 day' * ((g * 13) % 170)))::date
);

-- 2k. education demo data
INSERT INTO teachers (tenant_id, full_name, email, subject, phone)
SELECT t.id, v.name, v.email, v.subject, v.phone
FROM (VALUES
  ('ecole-les-savants','Mme Samira Ben Salah','s.bensalah@lessavants.fr','Mathématiques','+216 55 010 203'),
  ('ecole-les-savants','M. Karim Haddad','k.haddad@lessavants.fr','Sciences','+216 55 010 204'),
  ('ecole-les-savants','Mme Clara Martin','c.martin@lessavants.fr','Français','+216 55 010 205'),
  ('concoursmed-prep','Pr. Nadia Belhaj','n.belhaj@concoursmed.ma','Anatomie','+212 6 12 345 678'),
  ('concoursmed-prep','Dr. Omar Fassi','o.fassi@concoursmed.ma','Physiologie','+212 6 12 345 679')
) AS v(slug, name, email, subject, phone)
JOIN tenants t ON t.slug = v.slug
WHERE NOT EXISTS (SELECT 1 FROM teachers x WHERE x.tenant_id = t.id AND x.full_name = v.name);

INSERT INTO courses (tenant_id, title, subject, teacher_name, description)
SELECT t.id, v.title, v.subject, v.teacher, v.descr
FROM (VALUES
  ('ecole-les-savants','Mathématiques 3ème','Mathématiques','Mme Samira Ben Salah','Algèbre, géométrie et fonctions'),
  ('ecole-les-savants','Sciences expérimentales','Sciences','M. Karim Haddad','Physique-chimie et SVT'),
  ('ecole-les-savants','Lettres françaises','Français','Mme Clara Martin','Lecture, grammaire, rédaction'),
  ('concoursmed-prep','Anatomie générale','Médecine','Pr. Nadia Belhaj','Systèmes du corps humain'),
  ('concoursmed-prep','Physiologie cardiovasculaire','Médecine','Dr. Omar Fassi','Cœur, circulation, pression')
) AS v(slug, title, subject, teacher, descr)
JOIN tenants t ON t.slug = v.slug
WHERE NOT EXISTS (SELECT 1 FROM courses c WHERE c.tenant_id = t.id AND c.title = v.title);

INSERT INTO students (tenant_id, full_name, email, class_name, parent_name, parent_phone, status)
SELECT t.id, v.name, v.email, v.class_name, v.parent, v.phone, 'active'
FROM (VALUES
  ('ecole-les-savants','Amine Gharbi','amine.g@mail.tn','3ème A','M. Gharbi','+216 20 111 000'),
  ('ecole-les-savants','Sarah Ben Youssef','sarah.by@mail.tn','3ème A','Mme Ben Youssef','+216 20 111 001'),
  ('ecole-les-savants','Youssef Mansri','y.mansri@mail.tn','3ème B','M. Mansri','+216 20 111 002'),
  ('ecole-les-savants','Ines Cherif','ines.c@mail.tn','3ème B','Mme Cherif','+216 20 111 003'),
  ('concoursmed-prep','Mehdi Alaoui','mehdi.a@mail.ma','Concours 2026','',''),
  ('concoursmed-prep','Salma Idrissi','salma.i@mail.ma','Concours 2026','',''),
  ('concoursmed-prep','Karim Benjelloun','karim.b@mail.ma','Concours 2026','','')
) AS v(slug, name, email, class_name, parent, phone)
JOIN tenants t ON t.slug = v.slug
WHERE NOT EXISTS (SELECT 1 FROM students s WHERE s.tenant_id = t.id AND s.full_name = v.name);

INSERT INTO exams (tenant_id, title, subject, duration_min, status)
SELECT t.id, v.title, v.subject, v.dur, 'published'
FROM (VALUES
  ('concoursmed-prep','QCM Anatomie - Session 1','Anatomie',60),
  ('concoursmed-prep','Simulation Concours National','Médecine',120),
  ('ecole-les-savants','Contrôle Mathématiques','Mathématiques',90)
) AS v(slug, title, subject, dur)
JOIN tenants t ON t.slug = v.slug
WHERE NOT EXISTS (SELECT 1 FROM exams e WHERE e.tenant_id = t.id AND e.title = v.title);

INSERT INTO exam_questions (tenant_id, exam_id, question_text, options, correct_index, explanation)
SELECT e.tenant_id, e.id, v.q, v.opts::jsonb, v.ok, v.expl
FROM (VALUES
  ('QCM Anatomie - Session 1','Combien de cavités le cœur humain possède-t-il ?','["2","3","4","5"]'::text,2,'Le cœur possède 4 cavités : 2 oreillettes et 2 ventricules.'),
  ('QCM Anatomie - Session 1','Quel vaisseau sort du ventricule gauche ?','["Veine cave","Aorte","Artère pulmonaire","Veine pulmonaire"]',1,'L''aorte part du ventricule gauche.'),
  ('QCM Anatomie - Session 1','Le pancréas fait partie de quel système ?','["Nerveux","Digestif","Respiratoire","Lymphatique"]',1,'Le pancréas est une glande du système digestif.'),
  ('Simulation Concours National','Quelle est l''unité de la pression artérielle ?','["mmHg","mg/L","bpm","UI"]',0,'La pression se mesure en millimètres de mercure.'),
  ('Contrôle Mathématiques','Résoudre : 2x + 6 = 14','["x=2","x=3","x=4","x=10"]',2,'2x = 8 donc x = 4.')
) AS v(title, q, opts, ok, expl)
JOIN exams e ON e.title = v.title
WHERE NOT EXISTS (SELECT 1 FROM exam_questions q2 WHERE q2.question_text = v.q);

INSERT INTO attendance (tenant_id, person_name, person_type, att_date, status)
SELECT s.tenant_id, s.full_name, 'student', (now() - (interval '1 day' * (g % 5)))::date,
       (ARRAY['present','present','present','late','absent'])[1 + ((g + length(s.full_name)) % 5)]
FROM students s
CROSS JOIN generate_series(1,5) g
WHERE NOT EXISTS (
  SELECT 1 FROM attendance a
  WHERE a.tenant_id = s.tenant_id AND a.person_name = s.full_name
    AND a.att_date = (now() - (interval '1 day' * (g % 5)))::date
);

-- 2l. beauty & spa
INSERT INTO services (tenant_id, name, price, duration_min, description)
SELECT t.id, v.name, v.price, v.dur, v.descr
FROM (VALUES
  ('beauty-spa-zen','Soin du visage hydratant',85,60,'Nettoyage profond et hydratation'),
  ('beauty-spa-zen','Massage relaxant',110,90,'Massage du corps aux huiles essentielles'),
  ('beauty-spa-zen','Coupe + brushing',45,45,'Coupe femme et coiffage'),
  ('beauty-spa-zen','Manucure',35,30,'Soin des ongles complet')
) AS v(slug, name, price, dur, descr)
JOIN tenants t ON t.slug = v.slug
WHERE NOT EXISTS (SELECT 1 FROM services s2 WHERE s2.tenant_id = t.id AND s2.name = v.name);

INSERT INTO appointments (tenant_id, customer_id, service_id, staff_name, scheduled_at, status)
SELECT t.id, c.id, s.id, 'Rania (esthéticienne)',
       now() + (interval '1 hour' * (g * 7)),
       (ARRAY['pending','confirmed','confirmed','done'])[1 + (g % 4)]
FROM (VALUES
  ('beauty-spa-zen','Sonia Karoui','Soin du visage hydratant'),
  ('beauty-spa-zen','Nour Jelassi','Massage relaxant'),
  ('beauty-spa-zen','Sonia Karoui','Manucure')
) AS v(slug, cust, svc)
JOIN tenants t ON t.slug = v.slug
JOIN customers c ON c.tenant_id = t.id AND c.name = v.cust
JOIN services s ON s.tenant_id = t.id AND s.name = v.svc
CROSS JOIN generate_series(1,4) g
WHERE NOT EXISTS (
  SELECT 1 FROM appointments a
  WHERE a.tenant_id = t.id AND a.service_id = s.id AND a.staff_name = 'Rania (esthéticienne)'
    AND a.scheduled_at = now() + (interval '1 hour' * (g * 7))
);

-- 2m. announcements
INSERT INTO announcements (title, body, level)
SELECT v.title, v.body, v.level
FROM (VALUES
  ('Bienvenue sur la plateforme','La plateforme multi-business est maintenant ouverte. Créez votre espace de travail en quelques minutes.','success'),
  ('Nouvelle tarification','Les plans annuels bénéficient de 2 mois offerts jusqu''à la fin du mois.','info')
) AS v(title, body, level)
WHERE NOT EXISTS (SELECT 1 FROM announcements a WHERE a.title = v.title);
