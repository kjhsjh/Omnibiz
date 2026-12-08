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
- "Mon compte" password change surfaced as a key icon in the top bar of both workspace and Super Admin layouts.

## Decisions, constraints & rationale

- Stack: Vite + React, Tailwind, React hooks, lucide-react icons, `@/` path alias (see `.bolt/prompt`).
- Tenant isolation enforced at the database level via row-level security on all 29 tables (Supabase today).
- Sectors determine available modules (per-sector module toggles); module catalogue managed by Super Admin.
- Subscription plans: Free through Enterprise, with editable pricing and limits.
- Demo data seeded for 5 businesses with 6 months of realistic orders, invoices, payments, expenses.
- Full CRUD + search implemented for products, orders, invoices, payments, expenses, customers, suppliers, appointments, services, courses, students, teachers, exams, attendance, branches.
- Super Admin dashboard: platform stats, business management (create/edit/suspend/delete/open), announcements.
- **Owner creation flow (fixed)**: Super Admin designates an owner at business creation; server calls send the required public anon key; server errors surfaced in UI; owner password mandatory at creation.
- **Repair flow for legacy businesses**: retroactive owner attach via edit modal (owner email + password), then refresh "Utilisateurs".
- Owner-only "Employés" tab: owner adds/removes members (roles: Directeur, Comptable, Responsable ventes, Employé, Enseignant, Client); member ops run through a secure server function verifying caller is Super Admin or owner.
- Super Admin "Utilisateurs" tab: all platform accounts with search and admin password reset (Super-Admin-only server function). Self password change via "Mon compte".
- **Migration decision resolved**: user chose MySQL with its own server for **intranet/offline use** (local network, no cloud dependency). No code changes made yet; existing Supabase connection preserved until migration starts.
- Project not yet connected to a Git repo; user was advised to connect the repo in Bolt, then create a branch (suggested: `omnibiz-mysql-intranet`) for the MySQL migration work. Migration requires replacing Supabase DB, auth, RLS, and server functions with a local backend layer.

## Open questions & assumptions

- MySQL server details (host, credentials, existing database?) not yet provided — needed before wiring the local backend.
- No code changed yet for the migration; plan to work on a dedicated GitHub branch once repo is connected.
- Customer-facing QR ordering page for restaurants — proposed, next candidate.
- Online payments for subscriptions — proposed, not yet built.
- Custom per-business roles — possible follow-up.
- Demo businesses lack owner accounts until repaired via the edit flow; verify owner creation works end-to-end after the fix.