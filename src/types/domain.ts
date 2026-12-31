export type ThemeMode = 'dark' | 'light';

export type AppointmentStatus =
  | 'confirmed'
  | 'completed'
  | 'cancelled_by_client'
  | 'cancelled_by_barber'
  | 'reschedule_suggested';

export type PaymentMethod = 'pix' | 'cash' | 'card';
export type SaleType = 'appointment' | 'walk_in' | 'product';
export type GainMode = 'autonomous' | 'commission';
export type ExpenseCategory = 'insumos' | 'produtos' | 'aluguel' | 'equipamentos' | 'outros';

export interface PublicBarber {
  id: string;
  name: string;
  instagram: string;
  avatar_url: string;
  bio: string;
  specialty: string;
  is_active: boolean;
  display_order: number;
}

export interface Barber extends PublicBarber {
  user_id: string;
  email: string;
  created_at?: string;
  updated_at?: string;
}

export interface BarberFinancialSettings {
  barber_id: string;
  gain_mode: GainMode;
  commission_percentage: number;
  monthly_goal: number;
  updated_at?: string;
}

export interface BarberAvailabilityOverview {
  barber_id: string;
  is_closed: boolean;
  is_full_day_blocked: boolean;
  busy_count: number;
  min_price: number;
}

export interface ServiceItem {
  id: string;
  barber_id: string;
  name: string;
  description: string;
  price: number;
  duration_minutes: number;
  is_active: boolean;
  sort_order: number;
}

export interface ClientSession {
  id: string;
  name: string;
  phone: string;
  phone_digits: string;
  session_token: string;
  is_owner?: boolean;
  is_returning?: boolean;
  created_at?: string;
}

export interface AppointmentServiceLine {
  id: string;
  service_id: string | null;
  service_name: string;
  price: number;
  duration_minutes: number;
}

export interface Appointment {
  id: string;
  barber_id: string;
  client_id: string;
  appointment_date: string; // YYYY-MM-DD
  start_time: string; // HH:MM
  end_time: string; // HH:MM
  total_duration_minutes: number;
  total_price: number;
  for_other: boolean;
  beneficiary_name: string | null;
  beneficiary_relation: string | null;
  status: AppointmentStatus;
  cancel_reason: string | null;
  cancelled_at: string | null;
  suggested_date: string | null;
  suggested_start_time: string | null;
  suggested_end_time: string | null;
  reschedule_accepted: boolean | null;
  notes: string | null;
  completed_at: string | null;
  created_at: string;
  barber?: {
    id: string;
    name: string;
    instagram: string;
    avatar_url: string;
    specialty?: string;
  };
  client?: {
    id: string;
    name: string;
    phone: string;
    phone_digits: string;
  };
  services: AppointmentServiceLine[];
}

export interface BusySlot {
  start_time: string; // HH:MM
  end_time: string; // HH:MM
  kind: 'appointment' | 'suggested' | 'blocked';
}

export interface DuplicateAppointmentInfo {
  id: string;
  appointment_date: string;
  start_time: string;
  end_time: string;
  total_price: number;
  barber_name: string;
  barber_instagram: string;
  services_summary: string;
}

export interface SaleLineJson {
  name: string;
  price: number;
  category: 'service' | 'product';
}

export interface Sale {
  id: string;
  barber_id: string;
  appointment_id: string | null;
  client_id: string | null;
  client_name: string;
  sale_date: string;
  sale_time: string;
  items_summary: string;
  items_json: SaleLineJson[];
  amount: number;
  payment_method: PaymentMethod;
  sale_type: SaleType;
  notes: string | null;
  created_at: string;
}

export interface BarberExpense {
  id: string;
  barber_id: string;
  expense_date: string;
  description: string;
  category: ExpenseCategory;
  amount: number;
  created_at: string;
}

export interface BlockedSlot {
  id: string;
  barber_id: string;
  blocked_date: string;
  start_time: string;
  end_time: string;
  is_full_day: boolean;
  reason: string;
  created_at: string;
}

export interface ClientRadarRecord {
  id: string;
  appointment_date: string;
  start_time: string;
  end_time: string;
  total_price: number;
  status: AppointmentStatus;
  for_other: boolean;
  beneficiary_name: string | null;
  beneficiary_relation: string | null;
  services_summary: string;
}

export interface ClientRadarItem {
  client_id: string;
  name: string;
  phone: string;
  active_count: number;
  completed_count: number;
  cancelled_count: number;
  total_spent: number;
  recent_records: ClientRadarRecord[];
}
