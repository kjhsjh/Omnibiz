import { useMemo } from 'react';
import {
  LayoutDashboard, Package, Boxes, Truck, ClipboardList, FileText, CreditCard, Wallet,
  Users, CalendarDays, Sparkles, UtensilsCrossed, ChefHat, BookOpen, GraduationCap,
  Presentation, ClipboardCheck, UserCheck, Building2, UserCog, BarChart3, ShoppingCart, Settings,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export const MODULE_ICONS: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard,
  pos: ShoppingCart,
  products: Package,
  inventory: Boxes,
  suppliers: Truck,
  orders: ClipboardList,
  invoices: FileText,
  payments: CreditCard,
  expenses: Wallet,
  customers: Users,
  appointments: CalendarDays,
  services: Sparkles,
  tables: UtensilsCrossed,
  kitchen: ChefHat,
  courses: BookOpen,
  students: GraduationCap,
  teachers: Presentation,
  exams: ClipboardCheck,
  attendance: UserCheck,
  branches: Building2,
  employees: UserCog,
  reports: BarChart3,
  settings: Settings,
};

export interface FieldDef {
  name: string;
  label: string;
  type: 'text' | 'number' | 'date' | 'textarea' | 'select' | 'ref';
  required?: boolean;
  options?: string[];
  /** for type ref: the table + label column to select options from */
  refTable?: string;
  refLabel?: string;
  inGrid?: boolean;
  inForm?: boolean;
  step?: string;
}

export interface ResourceDef {
  key: string;
  table: string;
  titleKey: string;
  order?: string;
  fields: FieldDef[];
}

export const RESOURCES: Record<string, ResourceDef> = {
  products: {
    key: 'products',
    table: 'products',
    titleKey: 'ws.products',
    order: 'created_at',
    fields: [
      { name: 'name', label: 'Nom', type: 'text', required: true, inGrid: true, inForm: true },
      { name: 'sku', label: 'SKU', type: 'text', inGrid: true, inForm: true },
      { name: 'category', label: 'Catégorie', type: 'text', inGrid: true, inForm: true },
      { name: 'price', label: 'Prix', type: 'number', step: '0.01', inGrid: true, inForm: true },
      { name: 'cost', label: 'Coût', type: 'number', step: '0.01', inForm: true },
      { name: 'stock', label: 'Stock', type: 'number', inGrid: true, inForm: true },
    ],
  },
  suppliers: {
    key: 'suppliers',
    table: 'suppliers',
    titleKey: 'Fournisseurs',
    order: 'name',
    fields: [
      { name: 'name', label: 'Nom', type: 'text', required: true, inGrid: true, inForm: true },
      { name: 'phone', label: 'Téléphone', type: 'text', inGrid: true, inForm: true },
      { name: 'email', label: 'E-mail', type: 'text', inGrid: true, inForm: true },
      { name: 'address', label: 'Adresse', type: 'text', inForm: true },
    ],
  },
  customers: {
    key: 'customers',
    table: 'customers',
    titleKey: 'ws.customers',
    order: 'created_at',
    fields: [
      { name: 'name', label: 'Nom', type: 'text', required: true, inGrid: true, inForm: true },
      { name: 'email', label: 'E-mail', type: 'text', inGrid: true, inForm: true },
      { name: 'phone', label: 'Téléphone', type: 'text', inGrid: true, inForm: true },
      { name: 'loyalty_points', label: 'Points fidélité', type: 'number', inGrid: true, inForm: true },
    ],
  },
  orders: {
    key: 'orders',
    table: 'orders',
    titleKey: 'ws.orders',
    order: 'created_at',
    fields: [
      { name: 'reference', label: 'Référence', type: 'text', inGrid: true, inForm: true },
      { name: 'customer_id', label: 'Client', type: 'ref', refTable: 'customers', refLabel: 'name', inGrid: true, inForm: true },
      { name: 'total', label: 'Total', type: 'number', step: '0.01', inGrid: true, inForm: true },
      { name: 'status', label: 'Statut', type: 'select', options: ['pending', 'confirmed', 'delivered', 'cancelled'], inGrid: true, inForm: true },
    ],
  },
  invoices: {
    key: 'invoices',
    table: 'invoices',
    titleKey: 'Factures',
    order: 'created_at',
    fields: [
      { name: 'number', label: 'Numéro', type: 'text', required: true, inGrid: true, inForm: true },
      { name: 'customer_id', label: 'Client', type: 'ref', refTable: 'customers', refLabel: 'name', inGrid: true, inForm: true },
      { name: 'amount', label: 'Montant', type: 'number', step: '0.01', inGrid: true, inForm: true },
      { name: 'status', label: 'Statut', type: 'select', options: ['draft', 'sent', 'paid', 'overdue'], inGrid: true, inForm: true },
      { name: 'due_date', label: 'Échéance', type: 'date', inGrid: true, inForm: true },
    ],
  },
  payments: {
    key: 'payments',
    table: 'payments',
    titleKey: 'Paiements',
    order: 'created_at',
    fields: [
      { name: 'invoice_id', label: 'Facture', type: 'ref', refTable: 'invoices', refLabel: 'number', inGrid: true, inForm: true },
      { name: 'amount', label: 'Montant', type: 'number', step: '0.01', inGrid: true, inForm: true },
      { name: 'method', label: 'Méthode', type: 'select', options: ['cash', 'card', 'transfer'], inGrid: true, inForm: true },
    ],
  },
  expenses: {
    key: 'expenses',
    table: 'expenses',
    titleKey: 'ws.expenses',
    order: 'spent_at',
    fields: [
      { name: 'label', label: 'Libellé', type: 'text', required: true, inGrid: true, inForm: true },
      { name: 'category', label: 'Catégorie', type: 'text', inGrid: true, inForm: true },
      { name: 'amount', label: 'Montant', type: 'number', step: '0.01', inGrid: true, inForm: true },
      { name: 'spent_at', label: 'Date', type: 'date', inGrid: true, inForm: true },
    ],
  },
  services: {
    key: 'services',
    table: 'services',
    titleKey: 'Services',
    order: 'name',
    fields: [
      { name: 'name', label: 'Nom', type: 'text', required: true, inGrid: true, inForm: true },
      { name: 'price', label: 'Prix', type: 'number', step: '0.01', inGrid: true, inForm: true },
      { name: 'duration_min', label: 'Durée (min)', type: 'number', inGrid: true, inForm: true },
      { name: 'description', label: 'Description', type: 'textarea', inForm: true },
    ],
  },
  appointments: {
    key: 'appointments',
    table: 'appointments',
    titleKey: 'Rendez-vous',
    order: 'scheduled_at',
    fields: [
      { name: 'customer_id', label: 'Client', type: 'ref', refTable: 'customers', refLabel: 'name', inGrid: true, inForm: true },
      { name: 'service_id', label: 'Service', type: 'ref', refTable: 'services', refLabel: 'name', inGrid: true, inForm: true },
      { name: 'staff_name', label: 'Personnel', type: 'text', inGrid: true, inForm: true },
      { name: 'scheduled_at', label: 'Date & heure', type: 'text', inGrid: true, inForm: true },
      { name: 'status', label: 'Statut', type: 'select', options: ['pending', 'confirmed', 'done', 'cancelled'], inGrid: true, inForm: true },
    ],
  },
  courses: {
    key: 'courses',
    table: 'courses',
    titleKey: 'Cours',
    order: 'created_at',
    fields: [
      { name: 'title', label: 'Titre', type: 'text', required: true, inGrid: true, inForm: true },
      { name: 'subject', label: 'Matière', type: 'text', inGrid: true, inForm: true },
      { name: 'teacher_name', label: 'Enseignant', type: 'text', inGrid: true, inForm: true },
      { name: 'description', label: 'Description', type: 'textarea', inForm: true },
    ],
  },
  students: {
    key: 'students',
    table: 'students',
    titleKey: 'Élèves',
    order: 'created_at',
    fields: [
      { name: 'full_name', label: 'Nom', type: 'text', required: true, inGrid: true, inForm: true },
      { name: 'email', label: 'E-mail', type: 'text', inGrid: true, inForm: true },
      { name: 'class_name', label: 'Classe', type: 'text', inGrid: true, inForm: true },
      { name: 'parent_name', label: 'Parent', type: 'text', inGrid: true, inForm: true },
      { name: 'parent_phone', label: 'Tél. parent', type: 'text', inForm: true },
      { name: 'medical_notes', label: 'Notes médicales', type: 'textarea', inForm: true },
    ],
  },
  teachers: {
    key: 'teachers',
    table: 'teachers',
    titleKey: 'Enseignants',
    order: 'full_name',
    fields: [
      { name: 'full_name', label: 'Nom', type: 'text', required: true, inGrid: true, inForm: true },
      { name: 'email', label: 'E-mail', type: 'text', inGrid: true, inForm: true },
      { name: 'subject', label: 'Matière', type: 'text', inGrid: true, inForm: true },
      { name: 'phone', label: 'Téléphone', type: 'text', inGrid: true, inForm: true },
    ],
  },
  exams: {
    key: 'exams',
    table: 'exams',
    titleKey: 'Examens',
    order: 'created_at',
    fields: [
      { name: 'title', label: 'Titre', type: 'text', required: true, inGrid: true, inForm: true },
      { name: 'subject', label: 'Matière', type: 'text', inGrid: true, inForm: true },
      { name: 'duration_min', label: 'Durée (min)', type: 'number', inGrid: true, inForm: true },
      { name: 'status', label: 'Statut', type: 'select', options: ['draft', 'published'], inGrid: true, inForm: true },
    ],
  },
  attendance: {
    key: 'attendance',
    table: 'attendance',
    titleKey: 'Présences',
    order: 'att_date',
    fields: [
      { name: 'person_name', label: 'Personne', type: 'text', required: true, inGrid: true, inForm: true },
      { name: 'person_type', label: 'Type', type: 'select', options: ['student', 'employee', 'child'], inGrid: true, inForm: true },
      { name: 'att_date', label: 'Date', type: 'date', inGrid: true, inForm: true },
      { name: 'status', label: 'Statut', type: 'select', options: ['present', 'absent', 'late'], inGrid: true, inForm: true },
    ],
  },
  branches: {
    key: 'branches',
    table: 'branches',
    titleKey: 'Branches',
    order: 'name',
    fields: [
      { name: 'name', label: 'Nom', type: 'text', required: true, inGrid: true, inForm: true },
      { name: 'address', label: 'Adresse', type: 'text', inGrid: true, inForm: true },
      { name: 'city', label: 'Ville', type: 'text', inGrid: true, inForm: true },
      { name: 'phone', label: 'Téléphone', type: 'text', inGrid: true, inForm: true },
    ],
  },
};

export const INVENTORY_FIELDS: FieldDef[] = [
  { name: 'name', label: 'Nom', type: 'text', required: true, inGrid: true, inForm: true },
  { name: 'sku', label: 'SKU', type: 'text', inGrid: true, inForm: true },
  { name: 'stock', label: 'Stock', type: 'number', inGrid: true, inForm: true },
  { name: 'low_stock_threshold', label: 'Seuil alerte', type: 'number', inGrid: true, inForm: true },
];

export function useResource(resourceKey: string): ResourceDef | undefined {
  return useMemo(() => RESOURCES[resourceKey], [resourceKey]);
}
