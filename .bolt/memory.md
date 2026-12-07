# Project memory

## Product intent & audience

- **OmniBiz**: multi-tenant SaaS platform for businesses, shops, and institutions to manage operations in one app with dynamic module configuration.
- Two tiers of users: platform-level Super Admins and per-business workspace users.
- First account created via signup bootstraps as Super Admin; afterwards no self-promotion (one-time bootstrap). This is the intended way to manually insert the Super Admin account with its own password.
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
- Tenant isolation enforced at the database level via row-level security on all 29 tables; even direct API access is restricted to a business's own records.
- Sectors determine available modules (per-sector module toggles); module catalogue managed by Super Admin.
- Subscription plans: Free through Enterprise, with editable pricing and limits.
- Demo data seeded for 5 businesses (electronics store, restaurant, school, medical-exam prep, beauty spa) with 6 months of realistic orders, invoices, payments, expenses.
- Full CRUD + search implemented for products, orders, invoices, payments, expenses, customers, suppliers, appointments, services, courses, students, teachers, exams, attendance, branches.
- Super Admin dashboard: platform stats (businesses, revenue, growth chart, popular sectors), business management (create/edit/suspend/delete/open), announcements.
- **Employee/member management**: Super Admin designates an owner when creating a business — owner account auto-created via email (+ optional initial password), or existing account attached; editing the email transfers ownership.
- Owner-only "Employés" tab in workspace: owner adds/removes members (roles: Directeur, Comptable, Responsable ventes, Employé, Enseignant, Client); not self/owner. Member ops run through a secure server function verifying caller is Super Admin or owner; RLS extended so owner can view their team.
- **User/password management (built)**: Super Admin "Utilisateurs" tab lists all platform accounts (name, email, roles, workspaces) with search and password reset action (admin sets a new password and communicates it). Password resets go through a secure server function restricted to Super Admin.
- **Self password change (built)**: every user (owner included) can change their own password via "Mon compte" (key icon); owners change the initial password set by the Super Admin on first login.

## Open questions & assumptions

- Customer-facing QR ordering page for restaurants — proposed, next candidate.
- Online payments for subscriptions — proposed, not yet built.
- Custom per-business roles — mentioned as a possible follow-up.
- No forced password-change-on-first-login flow; owners are expected to use "Mon compte" voluntarily.