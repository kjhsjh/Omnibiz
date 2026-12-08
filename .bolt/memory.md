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
- Tenant isolation enforced at the database level via row-level security on all 29 tables.
- Sectors determine available modules (per-sector module toggles); module catalogue managed by Super Admin.
- Subscription plans: Free through Enterprise, with editable pricing and limits.
- Demo data seeded for 5 businesses with 6 months of realistic orders, invoices, payments, expenses.
- Full CRUD + search implemented for products, orders, invoices, payments, expenses, customers, suppliers, appointments, services, courses, students, teachers, exams, attendance, branches.
- Super Admin dashboard: platform stats, business management (create/edit/suspend/delete/open), announcements.
- **Owner creation flow (fixed)**: Super Admin designates an owner when creating a business. Server calls now send the required public anon key; server errors are surfaced in the UI instead of being silently swallowed. Owner password is **mandatory** at business creation.
- **Repair flow for legacy businesses**: businesses created without owner accounts can be attached retroactively via the edit (pencil) modal — set owner email + chosen password, save, then refresh "Utilisateurs" so the account appears; "Ouvrir" then works.
- Owner-only "Employés" tab in workspace: owner adds/removes members (roles: Directeur, Comptable, Responsable ventes, Employé, Enseignant, Client); not self/owner. Member ops run through a secure server function verifying caller is Super Admin or owner.
- Super Admin "Utilisateurs" tab lists all platform accounts with search and admin password reset (via secure Super-Admin-only server function). Self password change via "Mon compte" for all users.

## Open questions & assumptions

- Customer-facing QR ordering page for restaurants — proposed, next candidate.
- Online payments for subscriptions — proposed, not yet built.
- Custom per-business roles — possible follow-up.
- Existing demo businesses lack owner accounts until repaired via the edit flow (passwords cannot be invented); verify owner creation works end-to-end after the fix.