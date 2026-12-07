# Project memory

## Product intent & audience

- **OmniBiz**: multi-tenant SaaS platform for businesses, shops, and institutions to manage operations in one app with dynamic module configuration.
- Two tiers of users: platform-level Super Admins and per-business workspace users.
- First account created via signup bootstraps as Super Admin; afterwards no self-promotion (one-time bootstrap).
- Default UI language French; also supports English and Arabic (with RTL). Light/dark mode toggle.
- New users get a "Créer mon entreprise" flow to register a workspace immediately after signup.

## Brand personality & voice

- French-first product naming and UI copy; onboarding voice is direct and action-oriented ("Créer mon entreprise").

## Visual design & UX direction

- Per-workspace theming: each business's brand color tints its workspace UI.
- Dashboards show KPIs (revenue, expenses, profit, low-stock alerts), 6-month revenue charts, recent orders.
- Lucide icons throughout (per `.bolt/prompt` conventions).

## Decisions, constraints & rationale

- Stack: Vite + React, Tailwind, React hooks, lucide-react icons, `@/` path alias (see `.bolt/prompt`).
- Tenant isolation enforced at the database level via row-level security on all 29 tables; even direct API access is restricted to a business's own records.
- Sectors determine available modules (per-sector module toggles); module catalogue managed by Super Admin.
- Subscription plans: Free through Enterprise, with editable pricing and limits.
- Demo data seeded for 5 businesses (electronics store, restaurant, school, medical-exam prep, beauty spa) with 6 months of realistic orders, invoices, payments, expenses.
- Full CRUD + search implemented for products, orders, invoices, payments, expenses, customers, suppliers, appointments, services, courses, students, teachers, exams, attendance, branches.
- Super Admin dashboard: platform stats (businesses, revenue, growth chart, popular sectors), business management (create/edit/suspend/delete/open), announcements.
- **Employee/member management (built)**: Super Admin designates an owner when creating a business — owner account auto-created via email (+ optional initial password), or existing account is attached; editing the email transfers ownership.
- Owner-only "Employés" tab in workspace: owner adds members (name, email, initial password, role among Directeur, Comptable, Responsable ventes, Employé, Enseignant, Client) and removes members (not self/owner). New members can log in with these credentials.
- These member operations run through a secure server function verifying the caller is Super Admin or the workspace owner; RLS extended so the owner can view their team.

## Open questions & assumptions

- ~~Per-user role assignment inside a workspace~~ — now built (see Decisions).
- Customer-facing QR ordering page for restaurants — proposed, next candidate.
- Online payments for subscriptions — proposed, not yet built.
- Custom per-business roles — mentioned as a possible follow-up.