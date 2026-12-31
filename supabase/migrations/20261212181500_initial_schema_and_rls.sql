-- ============================================================================
-- Iris Barber — Initial Relational Schema, Triggers, Storage, RPCs & Strict RLS
-- Region: South America (São Paulo) - sa-east-1
-- ============================================================================

-- 1. Utility Functions
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.normalize_br_phone(p_raw text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_digits text;
BEGIN
  v_digits := regexp_replace(coalesce(p_raw, ''), '\D', '', 'g');
  IF length(v_digits) IN (12, 13) AND left(v_digits, 2) = '55' THEN
    v_digits := substr(v_digits, 3);
  END IF;
  RETURN v_digits;
END;
$$;

CREATE OR REPLACE FUNCTION public.format_br_phone(p_digits text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  d text := public.normalize_br_phone(p_digits);
BEGIN
  IF length(d) = 11 THEN
    RETURN '(' || substr(d, 1, 2) || ') ' || substr(d, 3, 5) || '-' || substr(d, 8, 4);
  ELSIF length(d) = 10 THEN
    RETURN '(' || substr(d, 1, 2) || ') ' || substr(d, 3, 4) || '-' || substr(d, 7, 4);
  ELSE
    RETURN p_digits;
  END IF;
END;
$$;

-- 2. Core Tables

-- 2.1 Barbers
CREATE TABLE IF NOT EXISTS public.barbers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  instagram text NOT NULL,
  email text NOT NULL UNIQUE,
  avatar_url text NOT NULL,
  bio text NOT NULL DEFAULT '',
  specialty text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  display_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_barbers_updated_at
BEFORE UPDATE ON public.barbers
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Helper to resolve currently authenticated barber ID
CREATE OR REPLACE FUNCTION public.get_my_barber_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id FROM public.barbers WHERE user_id = auth.uid() LIMIT 1;
$$;

-- 2.2 Barber Private Financial Settings
CREATE TABLE IF NOT EXISTS public.barber_financial_settings (
  barber_id uuid PRIMARY KEY REFERENCES public.barbers(id) ON DELETE CASCADE,
  gain_mode text NOT NULL DEFAULT 'autonomous' CHECK (gain_mode IN ('autonomous', 'commission')),
  commission_percentage numeric(5,2) NOT NULL DEFAULT 100.00 CHECK (commission_percentage >= 0 AND commission_percentage <= 100),
  monthly_goal numeric(10,2) NOT NULL DEFAULT 6000.00 CHECK (monthly_goal >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_barber_fin_settings_updated_at
BEFORE UPDATE ON public.barber_financial_settings
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2.3 Services (Per Barber Price Table)
CREATE TABLE IF NOT EXISTS public.services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  barber_id uuid NOT NULL REFERENCES public.barbers(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  price numeric(10,2) NOT NULL CHECK (price >= 0),
  duration_minutes integer NOT NULL CHECK (duration_minutes >= 5 AND duration_minutes <= 360),
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_services_barber_active ON public.services(barber_id, is_active, sort_order);

CREATE TRIGGER trg_services_updated_at
BEFORE UPDATE ON public.services
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2.4 Clients
CREATE TABLE IF NOT EXISTS public.clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  phone text NOT NULL,
  phone_digits text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_clients_phone_digits ON public.clients(phone_digits);

CREATE TRIGGER trg_clients_updated_at
BEFORE UPDATE ON public.clients
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2.5 Appointments
CREATE TABLE IF NOT EXISTS public.appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  barber_id uuid NOT NULL REFERENCES public.barbers(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  appointment_date date NOT NULL,
  start_time time NOT NULL,
  end_time time NOT NULL,
  total_duration_minutes integer NOT NULL CHECK (total_duration_minutes > 0),
  total_price numeric(10,2) NOT NULL CHECK (total_price >= 0),
  for_other boolean NOT NULL DEFAULT false,
  beneficiary_name text,
  beneficiary_relation text,
  status text NOT NULL DEFAULT 'confirmed' CHECK (
    status IN (
      'confirmed',
      'completed',
      'cancelled_by_client',
      'cancelled_by_barber',
      'reschedule_suggested'
    )
  ),
  cancel_reason text,
  cancelled_at timestamptz,
  suggested_date date,
  suggested_start_time time,
  suggested_end_time time,
  reschedule_responded_at timestamptz,
  reschedule_accepted boolean,
  notes text,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_appointments_time_order CHECK (end_time > start_time)
);

CREATE INDEX IF NOT EXISTS idx_appointments_barber_date ON public.appointments(barber_id, appointment_date, status);
CREATE INDEX IF NOT EXISTS idx_appointments_client_status ON public.appointments(client_id, status, appointment_date);
CREATE INDEX IF NOT EXISTS idx_appointments_suggested_date ON public.appointments(barber_id, suggested_date) WHERE status = 'reschedule_suggested';

CREATE TRIGGER trg_appointments_updated_at
BEFORE UPDATE ON public.appointments
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Critical Anti-Duplicity Database Trigger (reinforces frontend + RPC check)
CREATE OR REPLACE FUNCTION public.enforce_anti_duplicity_self_appointment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_now_time time := (now() AT TIME ZONE 'America/Sao_Paulo')::time;
BEGIN
  IF NEW.for_other = false AND NEW.status = 'confirmed' THEN
    -- Only enforce for upcoming/active appointments
    IF NEW.appointment_date > v_today OR (NEW.appointment_date = v_today AND NEW.end_time > v_now_time) THEN
      IF EXISTS (
        SELECT 1
        FROM public.appointments a
        WHERE a.client_id = NEW.client_id
          AND a.id IS DISTINCT FROM NEW.id
          AND a.for_other = false
          AND a.status = 'confirmed'
          AND (
            a.appointment_date > v_today
            OR (a.appointment_date = v_today AND a.end_time > v_now_time)
          )
      ) THEN
        RAISE EXCEPTION 'DUPLICATE_SELF_APPOINTMENT: Cliente já possui um agendamento ativo confirmado para si mesmo.'
          USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_prevent_duplicate_self_appointment
BEFORE INSERT ON public.appointments
FOR EACH ROW EXECUTE FUNCTION public.enforce_anti_duplicity_self_appointment();

-- 2.6 Appointment Services (Line items snapshot)
CREATE TABLE IF NOT EXISTS public.appointment_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL REFERENCES public.appointments(id) ON DELETE CASCADE,
  service_id uuid REFERENCES public.services(id) ON DELETE SET NULL,
  service_name text NOT NULL,
  price numeric(10,2) NOT NULL CHECK (price >= 0),
  duration_minutes integer NOT NULL CHECK (duration_minutes > 0)
);

CREATE INDEX IF NOT EXISTS idx_appointment_services_appt ON public.appointment_services(appointment_id);

-- 2.7 Sales (Daily Cash Register & Monthly Revenue)
CREATE TABLE IF NOT EXISTS public.sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  barber_id uuid NOT NULL REFERENCES public.barbers(id) ON DELETE CASCADE,
  appointment_id uuid UNIQUE REFERENCES public.appointments(id) ON DELETE SET NULL,
  client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL,
  client_name text NOT NULL DEFAULT 'Cliente Avulso',
  sale_date date NOT NULL,
  sale_time time NOT NULL DEFAULT ((now() AT TIME ZONE 'America/Sao_Paulo')::time),
  items_summary text NOT NULL,
  items_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  amount numeric(10,2) NOT NULL CHECK (amount >= 0),
  payment_method text NOT NULL CHECK (payment_method IN ('pix', 'cash', 'card')),
  sale_type text NOT NULL DEFAULT 'appointment' CHECK (sale_type IN ('appointment', 'walk_in', 'product')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sales_barber_date ON public.sales(barber_id, sale_date DESC);
CREATE INDEX IF NOT EXISTS idx_sales_client ON public.sales(client_id);

-- 2.8 Barber Expenses (Monthly Deductions / Costs)
CREATE TABLE IF NOT EXISTS public.barber_expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  barber_id uuid NOT NULL REFERENCES public.barbers(id) ON DELETE CASCADE,
  expense_date date NOT NULL,
  description text NOT NULL,
  category text NOT NULL DEFAULT 'insumos' CHECK (category IN ('insumos', 'produtos', 'aluguel', 'equipamentos', 'outros')),
  amount numeric(10,2) NOT NULL CHECK (amount >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_barber_expenses_barber_date ON public.barber_expenses(barber_id, expense_date DESC);

-- 2.9 Blocked Slots (Lunch, Break, Day off)
CREATE TABLE IF NOT EXISTS public.blocked_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  barber_id uuid NOT NULL REFERENCES public.barbers(id) ON DELETE CASCADE,
  blocked_date date NOT NULL,
  start_time time NOT NULL,
  end_time time NOT NULL,
  is_full_day boolean NOT NULL DEFAULT false,
  reason text NOT NULL DEFAULT 'Horário bloqueado',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_blocked_slots_time_order CHECK (end_time > start_time)
);

CREATE INDEX IF NOT EXISTS idx_blocked_slots_barber_date ON public.blocked_slots(barber_id, blocked_date);

-- ============================================================================
-- 3. Strict Row Level Security (RLS) Policies
-- ============================================================================

ALTER TABLE public.barbers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.barber_financial_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointment_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.barber_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blocked_slots ENABLE ROW LEVEL SECURITY;

-- 3.1 barbers: public read, strictly self update
CREATE POLICY "Public can view barbers"
  ON public.barbers FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Barber can update own profile"
  ON public.barbers FOR UPDATE
  TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

-- 3.2 barber_financial_settings: strictly isolated per barber
CREATE POLICY "Barber manages own financial settings"
  ON public.barber_financial_settings FOR ALL
  TO authenticated
  USING (barber_id = (SELECT public.get_my_barber_id()))
  WITH CHECK (barber_id = (SELECT public.get_my_barber_id()));

-- 3.3 services: public read, strictly owning barber write
CREATE POLICY "Public can view services"
  ON public.services FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Barber can insert own services"
  ON public.services FOR INSERT
  TO authenticated
  WITH CHECK (barber_id = (SELECT public.get_my_barber_id()));

CREATE POLICY "Barber can update own services"
  ON public.services FOR UPDATE
  TO authenticated
  USING (barber_id = (SELECT public.get_my_barber_id()))
  WITH CHECK (barber_id = (SELECT public.get_my_barber_id()));

CREATE POLICY "Barber can delete own services"
  ON public.services FOR DELETE
  TO authenticated
  USING (barber_id = (SELECT public.get_my_barber_id()));

-- 3.4 clients: authenticated barber can view clients who interacted with them
CREATE POLICY "Barber can view own clients"
  ON public.clients FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.appointments a
      WHERE a.client_id = clients.id
        AND a.barber_id = (SELECT public.get_my_barber_id())
    )
    OR EXISTS (
      SELECT 1 FROM public.sales s
      WHERE s.client_id = clients.id
        AND s.barber_id = (SELECT public.get_my_barber_id())
    )
  );

-- 3.5 appointments: strictly isolated per barber
CREATE POLICY "Barber manages own appointments"
  ON public.appointments FOR ALL
  TO authenticated
  USING (barber_id = (SELECT public.get_my_barber_id()))
  WITH CHECK (barber_id = (SELECT public.get_my_barber_id()));

-- 3.6 appointment_services: strictly isolated per owning barber
CREATE POLICY "Barber manages own appointment services"
  ON public.appointment_services FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.appointments a
      WHERE a.id = appointment_services.appointment_id
        AND a.barber_id = (SELECT public.get_my_barber_id())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.appointments a
      WHERE a.id = appointment_services.appointment_id
        AND a.barber_id = (SELECT public.get_my_barber_id())
    )
  );

-- 3.7 sales: strictly isolated per barber (zero cross-barber visibility)
CREATE POLICY "Barber manages own sales"
  ON public.sales FOR ALL
  TO authenticated
  USING (barber_id = (SELECT public.get_my_barber_id()))
  WITH CHECK (barber_id = (SELECT public.get_my_barber_id()));

-- 3.8 barber_expenses: strictly isolated per barber
CREATE POLICY "Barber manages own expenses"
  ON public.barber_expenses FOR ALL
  TO authenticated
  USING (barber_id = (SELECT public.get_my_barber_id()))
  WITH CHECK (barber_id = (SELECT public.get_my_barber_id()));

-- 3.9 blocked_slots: strictly isolated per barber
CREATE POLICY "Barber manages own blocked slots"
  ON public.blocked_slots FOR ALL
  TO authenticated
  USING (barber_id = (SELECT public.get_my_barber_id()))
  WITH CHECK (barber_id = (SELECT public.get_my_barber_id()));

-- ============================================================================
-- 4. Supabase Storage Bucket & Policies (barber-avatars)
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'barber-avatars',
  'barber-avatars',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml', 'image/gif']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE POLICY "Public read access for barber avatars"
  ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'barber-avatars');

CREATE POLICY "Barber can upload own avatar"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'barber-avatars'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );

CREATE POLICY "Barber can update own avatar"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'barber-avatars'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  )
  WITH CHECK (
    bucket_id = 'barber-avatars'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );

CREATE POLICY "Barber can delete own avatar"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'barber-avatars'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );

-- ============================================================================
-- 5. Secure Domain RPCs (Client Flows & Atomic Barber Actions)
-- ============================================================================

-- 5.1 Lookup returning client by phone digits
CREATE OR REPLACE FUNCTION public.lookup_client_by_phone(p_phone text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_digits text := public.normalize_br_phone(p_phone);
  v_client public.clients%ROWTYPE;
BEGIN
  IF length(v_digits) < 10 THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT * INTO v_client
  FROM public.clients
  WHERE phone_digits = v_digits
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  RETURN jsonb_build_object(
    'found', true,
    'client', jsonb_build_object(
      'id', v_client.id,
      'name', v_client.name,
      'phone', v_client.phone,
      'phone_digits', v_client.phone_digits,
      'created_at', v_client.created_at
    )
  );
END;
$$;

-- 5.2 Identify or register client on welcome screen
CREATE OR REPLACE FUNCTION public.identify_client(p_name text, p_phone text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_digits text := public.normalize_br_phone(p_phone);
  v_formatted_phone text;
  v_clean_name text := trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_client public.clients%ROWTYPE;
  v_is_returning boolean := false;
BEGIN
  IF length(v_digits) NOT IN (10, 11) THEN
    RAISE EXCEPTION 'Informe um número de WhatsApp válido com DDD.';
  END IF;

  v_formatted_phone := public.format_br_phone(v_digits);

  SELECT * INTO v_client
  FROM public.clients
  WHERE phone_digits = v_digits
  LIMIT 1;

  IF FOUND THEN
    v_is_returning := true;
    IF length(v_clean_name) >= 3 AND lower(v_clean_name) IS DISTINCT FROM lower(v_client.name) THEN
      UPDATE public.clients
      SET name = v_clean_name,
          phone = v_formatted_phone
      WHERE id = v_client.id
      RETURNING * INTO v_client;
    END IF;
  ELSE
    IF length(v_clean_name) < 3 THEN
      RAISE EXCEPTION 'Informe seu nome e sobrenome.';
    END IF;

    INSERT INTO public.clients (name, phone, phone_digits)
    VALUES (v_clean_name, v_formatted_phone, v_digits)
    RETURNING * INTO v_client;
  END IF;

  RETURN jsonb_build_object(
    'id', v_client.id,
    'name', v_client.name,
    'phone', v_client.phone,
    'phone_digits', v_client.phone_digits,
    'is_returning', v_is_returning,
    'created_at', v_client.created_at
  );
END;
$$;

-- 5.3 Public busy slots for a barber on a specific date (no private data exposed)
CREATE OR REPLACE FUNCTION public.get_barber_busy_slots(p_barber_id uuid, p_date date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_slots jsonb;
BEGIN
  SELECT coalesce(jsonb_agg(slot_obj ORDER BY start_time), '[]'::jsonb)
  INTO v_slots
  FROM (
    SELECT
      to_char(a.start_time, 'HH24:MI') AS start_time,
      to_char(a.end_time, 'HH24:MI') AS end_time,
      'appointment'::text AS kind
    FROM public.appointments a
    WHERE a.barber_id = p_barber_id
      AND a.appointment_date = p_date
      AND a.status = 'confirmed'

    UNION ALL

    SELECT
      to_char(a.suggested_start_time, 'HH24:MI') AS start_time,
      to_char(a.suggested_end_time, 'HH24:MI') AS end_time,
      'suggested'::text AS kind
    FROM public.appointments a
    WHERE a.barber_id = p_barber_id
      AND a.suggested_date = p_date
      AND a.status = 'reschedule_suggested'
      AND a.suggested_start_time IS NOT NULL
      AND a.suggested_end_time IS NOT NULL

    UNION ALL

    SELECT
      to_char(b.start_time, 'HH24:MI') AS start_time,
      to_char(b.end_time, 'HH24:MI') AS end_time,
      'blocked'::text AS kind
    FROM public.blocked_slots b
    WHERE b.barber_id = p_barber_id
      AND b.blocked_date = p_date
  ) slot_obj;

  RETURN v_slots;
END;
$$;

-- 5.4 Availability summary across all active barbers for a target date
CREATE OR REPLACE FUNCTION public.get_barbers_availability_overview(p_date date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_dow int := EXTRACT(DOW FROM p_date)::int; -- 0=Sun, 1=Mon, ..., 6=Sat
  v_result jsonb;
BEGIN
  IF v_dow = 1 THEN
    -- Monday closed
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'barber_id', b.id,
      'is_closed', true,
      'is_full_day_blocked', false,
      'busy_count', 0,
      'min_price', coalesce((SELECT min(s.price) FROM public.services s WHERE s.barber_id = b.id AND s.is_active = true), 35)
    )), '[]'::jsonb)
    INTO v_result
    FROM public.barbers b
    WHERE b.is_active = true;
    RETURN v_result;
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'barber_id', b.id,
    'is_closed', false,
    'is_full_day_blocked', EXISTS (
      SELECT 1 FROM public.blocked_slots bl
      WHERE bl.barber_id = b.id AND bl.blocked_date = p_date AND bl.is_full_day = true
    ),
    'busy_count', (
      SELECT count(*)::int FROM public.appointments a
      WHERE a.barber_id = b.id AND a.appointment_date = p_date AND a.status = 'confirmed'
    ),
    'min_price', coalesce((SELECT min(s.price) FROM public.services s WHERE s.barber_id = b.id AND s.is_active = true), 35)
  )), '[]'::jsonb)
  INTO v_result
  FROM public.barbers b
  WHERE b.is_active = true;

  RETURN v_result;
END;
$$;

-- 5.5 Fetch client's own appointments enriched with barber & services
CREATE OR REPLACE FUNCTION public.get_client_appointments(p_client_id uuid, p_phone text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_digits text := public.normalize_br_phone(p_phone);
  v_result jsonb;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.clients c
    WHERE c.id = p_client_id AND c.phone_digits = v_digits
  ) THEN
    RAISE EXCEPTION 'Sessão de cliente inválida.';
  END IF;

  SELECT coalesce(jsonb_agg(appt_json ORDER BY a.appointment_date DESC, a.start_time DESC), '[]'::jsonb)
  INTO v_result
  FROM public.appointments a
  JOIN public.barbers b ON b.id = a.barber_id
  CROSS JOIN LATERAL (
    SELECT jsonb_build_object(
      'id', a.id,
      'barber_id', a.barber_id,
      'client_id', a.client_id,
      'appointment_date', a.appointment_date,
      'start_time', to_char(a.start_time, 'HH24:MI'),
      'end_time', to_char(a.end_time, 'HH24:MI'),
      'total_duration_minutes', a.total_duration_minutes,
      'total_price', a.total_price,
      'for_other', a.for_other,
      'beneficiary_name', a.beneficiary_name,
      'beneficiary_relation', a.beneficiary_relation,
      'status', a.status,
      'cancel_reason', a.cancel_reason,
      'cancelled_at', a.cancelled_at,
      'suggested_date', a.suggested_date,
      'suggested_start_time', CASE WHEN a.suggested_start_time IS NOT NULL THEN to_char(a.suggested_start_time, 'HH24:MI') ELSE NULL END,
      'suggested_end_time', CASE WHEN a.suggested_end_time IS NOT NULL THEN to_char(a.suggested_end_time, 'HH24:MI') ELSE NULL END,
      'reschedule_accepted', a.reschedule_accepted,
      'notes', a.notes,
      'completed_at', a.completed_at,
      'created_at', a.created_at,
      'barber', jsonb_build_object(
        'id', b.id,
        'name', b.name,
        'instagram', b.instagram,
        'avatar_url', b.avatar_url,
        'specialty', b.specialty
      ),
      'services', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'id', aps.id,
          'service_id', aps.service_id,
          'service_name', aps.service_name,
          'price', aps.price,
          'duration_minutes', aps.duration_minutes
        ))
        FROM public.appointment_services aps
        WHERE aps.appointment_id = a.id
      ), '[]'::jsonb)
    ) AS appt_json
  ) sub
  WHERE a.client_id = p_client_id;

  RETURN v_result;
END;
$$;

-- 5.6 Create Client Appointment (with Anti-Duplicity Lock + Overlap & Business Hours Validation)
CREATE OR REPLACE FUNCTION public.create_client_appointment(
  p_client_id uuid,
  p_phone text,
  p_barber_id uuid,
  p_service_ids uuid[],
  p_date date,
  p_start_time time,
  p_for_other boolean DEFAULT false,
  p_beneficiary_name text DEFAULT NULL,
  p_beneficiary_relation text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_digits text := public.normalize_br_phone(p_phone);
  v_today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_now_time time := (now() AT TIME ZONE 'America/Sao_Paulo')::time;
  v_dow int := EXTRACT(DOW FROM p_date)::int;
  v_open_time time := '09:00'::time;
  v_close_time time;
  v_total_price numeric(10,2) := 0;
  v_total_duration int := 0;
  v_service_count int := 0;
  v_end_time time;
  v_existing_id uuid;
  v_existing_json jsonb;
  v_new_id uuid;
  v_created_json jsonb;
BEGIN
  -- 1. Validate client ownership
  IF NOT EXISTS (
    SELECT 1 FROM public.clients c
    WHERE c.id = p_client_id AND c.phone_digits = v_digits
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_CLIENT', 'message', 'Sessão inválida. Identifique-se novamente.');
  END IF;

  -- 2. Validate beneficiary when booking for another person
  IF coalesce(p_for_other, false) = true AND length(trim(coalesce(p_beneficiary_name, ''))) < 2 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'BENEFICIARY_REQUIRED', 'message', 'Informe o nome da pessoa para quem é o corte.');
  END IF;

  -- 3. Critical Anti-Duplicity Check when booking for self
  IF coalesce(p_for_other, false) = false THEN
    SELECT a.id INTO v_existing_id
    FROM public.appointments a
    WHERE a.client_id = p_client_id
      AND a.for_other = false
      AND a.status = 'confirmed'
      AND (
        a.appointment_date > v_today
        OR (a.appointment_date = v_today AND a.end_time > v_now_time)
      )
    ORDER BY a.appointment_date ASC, a.start_time ASC
    LIMIT 1;

    IF v_existing_id IS NOT NULL THEN
      SELECT jsonb_build_object(
        'id', a.id,
        'appointment_date', a.appointment_date,
        'start_time', to_char(a.start_time, 'HH24:MI'),
        'end_time', to_char(a.end_time, 'HH24:MI'),
        'total_price', a.total_price,
        'barber_name', b.name,
        'barber_instagram', b.instagram,
        'services_summary', (
          SELECT string_agg(aps.service_name, ' + ')
          FROM public.appointment_services aps
          WHERE aps.appointment_id = a.id
        )
      )
      INTO v_existing_json
      FROM public.appointments a
      JOIN public.barbers b ON b.id = a.barber_id
      WHERE a.id = v_existing_id;

      RETURN jsonb_build_object(
        'ok', false,
        'code', 'DUPLICATE_SELF_APPOINTMENT',
        'message', 'Você já possui um agendamento ativo para você mesmo.',
        'existing_appointment', v_existing_json
      );
    END IF;
  END IF;

  -- 4. Validate Services
  SELECT
    coalesce(sum(s.price), 0),
    coalesce(sum(s.duration_minutes), 0),
    count(*)::int
  INTO v_total_price, v_total_duration, v_service_count
  FROM public.services s
  WHERE s.barber_id = p_barber_id
    AND s.is_active = true
    AND s.id = ANY(p_service_ids);

  IF v_service_count = 0 OR v_total_duration <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_SERVICES', 'message', 'Selecione ao menos um serviço válido.');
  END IF;

  -- 5. Validate Business Days & Operating Hours
  IF v_dow = 1 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'SHOP_CLOSED', 'message', 'A Iris Barber não abre às segundas-feiras.');
  ELSIF v_dow = 0 THEN
    v_close_time := '13:00'::time;
  ELSE
    v_close_time := '21:00'::time;
  END IF;

  IF p_date < v_today OR (p_date = v_today AND p_start_time <= v_now_time) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'PAST_SLOT', 'message', 'Escolha um horário futuro válido.');
  END IF;

  v_end_time := p_start_time + make_interval(mins => v_total_duration);

  IF p_start_time < v_open_time OR v_end_time > v_close_time OR v_end_time <= p_start_time THEN
    RETURN jsonb_build_object('ok', false, 'code', 'OUTSIDE_HOURS', 'message', 'O serviço selecionado ultrapassa o horário de fechamento da barbearia.');
  END IF;

  -- 6. Validate Slot Availability (Confirmed appointments, pending suggestions & blocked slots)
  IF EXISTS (
    SELECT 1 FROM public.appointments a
    WHERE a.barber_id = p_barber_id
      AND a.appointment_date = p_date
      AND a.status = 'confirmed'
      AND a.start_time < v_end_time
      AND a.end_time > p_start_time
  ) OR EXISTS (
    SELECT 1 FROM public.appointments a
    WHERE a.barber_id = p_barber_id
      AND a.suggested_date = p_date
      AND a.status = 'reschedule_suggested'
      AND a.suggested_start_time < v_end_time
      AND a.suggested_end_time > p_start_time
  ) OR EXISTS (
    SELECT 1 FROM public.blocked_slots bl
    WHERE bl.barber_id = p_barber_id
      AND bl.blocked_date = p_date
      AND bl.start_time < v_end_time
      AND bl.end_time > p_start_time
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'SLOT_UNAVAILABLE', 'message', 'Este horário acabou de ficar indisponível. Por favor, selecione outro horário.');
  END IF;

  -- 7. Insert Appointment & Line Items
  INSERT INTO public.appointments (
    barber_id,
    client_id,
    appointment_date,
    start_time,
    end_time,
    total_duration_minutes,
    total_price,
    for_other,
    beneficiary_name,
    beneficiary_relation,
    status,
    notes
  ) VALUES (
    p_barber_id,
    p_client_id,
    p_date,
    p_start_time,
    v_end_time,
    v_total_duration,
    v_total_price,
    coalesce(p_for_other, false),
    CASE WHEN coalesce(p_for_other, false) THEN trim(p_beneficiary_name) ELSE NULL END,
    CASE WHEN coalesce(p_for_other, false) THEN nullif(trim(coalesce(p_beneficiary_relation, '')), '') ELSE NULL END,
    'confirmed',
    nullif(trim(coalesce(p_notes, '')), '')
  )
  RETURNING id INTO v_new_id;

  INSERT INTO public.appointment_services (appointment_id, service_id, service_name, price, duration_minutes)
  SELECT v_new_id, s.id, s.name, s.price, s.duration_minutes
  FROM public.services s
  WHERE s.barber_id = p_barber_id
    AND s.is_active = true
    AND s.id = ANY(p_service_ids)
  ORDER BY s.sort_order ASC, s.name ASC;

  -- 8. Return full ticket payload
  SELECT (elem) INTO v_created_json
  FROM jsonb_array_elements(public.get_client_appointments(p_client_id, p_phone)) AS elem
  WHERE (elem->>'id')::uuid = v_new_id
  LIMIT 1;

  RETURN jsonb_build_object(
    'ok', true,
    'appointment', v_created_json
  );
END;
$$;

-- 5.7 Client Cancel Own Appointment
CREATE OR REPLACE FUNCTION public.client_cancel_appointment(
  p_client_id uuid,
  p_phone text,
  p_appointment_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_digits text := public.normalize_br_phone(p_phone);
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.clients c
    WHERE c.id = p_client_id AND c.phone_digits = v_digits
  ) THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Sessão de cliente inválida.');
  END IF;

  UPDATE public.appointments
  SET status = 'cancelled_by_client',
      cancel_reason = coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Cancelado pelo cliente'),
      cancelled_at = now()
  WHERE id = p_appointment_id
    AND client_id = p_client_id
    AND status IN ('confirmed', 'reschedule_suggested');

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Agendamento não encontrado ou já encerrado.');
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- 5.8 Client Accept or Reject Barber Reschedule Suggestion
CREATE OR REPLACE FUNCTION public.client_respond_reschedule(
  p_client_id uuid,
  p_phone text,
  p_appointment_id uuid,
  p_accept boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_digits text := public.normalize_br_phone(p_phone);
  v_today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_now_time time := (now() AT TIME ZONE 'America/Sao_Paulo')::time;
  v_appt public.appointments%ROWTYPE;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.clients c
    WHERE c.id = p_client_id AND c.phone_digits = v_digits
  ) THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Sessão de cliente inválida.');
  END IF;

  SELECT * INTO v_appt
  FROM public.appointments
  WHERE id = p_appointment_id
    AND client_id = p_client_id
    AND status = 'reschedule_suggested'
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Proposta de remarcação não encontrada.');
  END IF;

  IF p_accept THEN
    IF v_appt.suggested_date IS NULL OR v_appt.suggested_start_time IS NULL OR v_appt.suggested_end_time IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'message', 'Horário sugerido inválido.');
    END IF;

    -- Anti-duplicity check if for self
    IF v_appt.for_other = false AND EXISTS (
      SELECT 1 FROM public.appointments a
      WHERE a.client_id = p_client_id
        AND a.id <> v_appt.id
        AND a.for_other = false
        AND a.status = 'confirmed'
        AND (
          a.appointment_date > v_today
          OR (a.appointment_date = v_today AND a.end_time > v_now_time)
        )
    ) THEN
      RETURN jsonb_build_object(
        'ok', false,
        'code', 'DUPLICATE_SELF_APPOINTMENT',
        'message', 'Você já possui outro agendamento ativo confirmado para si mesmo. Cancele o outro antes de aceitar esta remarcação.'
      );
    END IF;

    -- Check slot collision on suggested slot
    IF EXISTS (
      SELECT 1 FROM public.appointments a
      WHERE a.barber_id = v_appt.barber_id
        AND a.id <> v_appt.id
        AND a.appointment_date = v_appt.suggested_date
        AND a.status = 'confirmed'
        AND a.start_time < v_appt.suggested_end_time
        AND a.end_time > v_appt.suggested_start_time
    ) OR EXISTS (
      SELECT 1 FROM public.blocked_slots bl
      WHERE bl.barber_id = v_appt.barber_id
        AND bl.blocked_date = v_appt.suggested_date
        AND bl.start_time < v_appt.suggested_end_time
        AND bl.end_time > v_appt.suggested_start_time
    ) THEN
      RETURN jsonb_build_object(
        'ok', false,
        'message', 'O horário sugerido não está mais livre. Faça um novo agendamento.'
      );
    END IF;

    UPDATE public.appointments
    SET appointment_date = v_appt.suggested_date,
        start_time = v_appt.suggested_start_time,
        end_time = v_appt.suggested_end_time,
        status = 'confirmed',
        reschedule_accepted = true,
        reschedule_responded_at = now()
    WHERE id = v_appt.id;
  ELSE
    UPDATE public.appointments
    SET status = 'cancelled_by_barber',
        reschedule_accepted = false,
        reschedule_responded_at = now()
    WHERE id = v_appt.id;
  END IF;

  RETURN jsonb_build_object('ok', true, 'accepted', p_accept);
END;
$$;

-- 5.9 Barber Atomic Complete Appointment & Register Sale
CREATE OR REPLACE FUNCTION public.barber_complete_appointment(
  p_appointment_id uuid,
  p_payment_method text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_barber_id uuid := public.get_my_barber_id();
  v_today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_now_time time := (now() AT TIME ZONE 'America/Sao_Paulo')::time;
  v_appt public.appointments%ROWTYPE;
  v_client_name text;
  v_display_client text;
  v_items_summary text;
  v_items_json jsonb;
  v_effective_sale_date date;
  v_sale_id uuid;
BEGIN
  IF v_barber_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado. Faça login como barbeiro.';
  END IF;

  IF p_payment_method NOT IN ('pix', 'cash', 'card') THEN
    RAISE EXCEPTION 'Forma de pagamento inválida.';
  END IF;

  SELECT * INTO v_appt
  FROM public.appointments
  WHERE id = p_appointment_id
    AND barber_id = v_barber_id
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Agendamento não encontrado na sua agenda.';
  END IF;

  SELECT c.name INTO v_client_name
  FROM public.clients c
  WHERE c.id = v_appt.client_id;

  IF v_appt.for_other AND length(trim(coalesce(v_appt.beneficiary_name, ''))) > 0 THEN
    v_display_client := trim(v_appt.beneficiary_name) || ' (por ' || coalesce(v_client_name, 'Cliente') || ')';
  ELSE
    v_display_client := coalesce(v_client_name, 'Cliente');
  END IF;

  SELECT
    coalesce(string_agg(aps.service_name, ' + '), 'Atendimento'),
    coalesce(jsonb_agg(jsonb_build_object(
      'name', aps.service_name,
      'price', aps.price,
      'category', 'service'
    )), '[]'::jsonb)
  INTO v_items_summary, v_items_json
  FROM public.appointment_services aps
  WHERE aps.appointment_id = v_appt.id;

  -- If completed early (future date), record in today's cash register so daily & monthly KPIs reflect immediately
  v_effective_sale_date := CASE
    WHEN v_appt.appointment_date > v_today THEN v_today
    ELSE v_appt.appointment_date
  END;

  UPDATE public.appointments
  SET status = 'completed',
      completed_at = now()
  WHERE id = v_appt.id;

  INSERT INTO public.sales (
    barber_id,
    appointment_id,
    client_id,
    client_name,
    sale_date,
    sale_time,
    items_summary,
    items_json,
    amount,
    payment_method,
    sale_type
  ) VALUES (
    v_barber_id,
    v_appt.id,
    v_appt.client_id,
    v_display_client,
    v_effective_sale_date,
    v_now_time,
    v_items_summary,
    v_items_json,
    v_appt.total_price,
    p_payment_method,
    'appointment'
  )
  ON CONFLICT (appointment_id) DO UPDATE SET
    payment_method = EXCLUDED.payment_method,
    amount = EXCLUDED.amount,
    sale_date = EXCLUDED.sale_date
  RETURNING id INTO v_sale_id;

  RETURN jsonb_build_object(
    'ok', true,
    'sale_id', v_sale_id,
    'sale_date', v_effective_sale_date,
    'amount', v_appt.total_price
  );
END;
$$;

-- 5.10 Barber Smart Cancel or Reschedule Suggestion
CREATE OR REPLACE FUNCTION public.barber_cancel_or_suggest_appointment(
  p_appointment_id uuid,
  p_reason text,
  p_suggest_new boolean DEFAULT false,
  p_suggested_date date DEFAULT NULL,
  p_suggested_start_time time DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_barber_id uuid := public.get_my_barber_id();
  v_appt public.appointments%ROWTYPE;
  v_clean_reason text := trim(coalesce(p_reason, ''));
  v_sug_end time;
  v_dow int;
  v_close_time time;
BEGIN
  IF v_barber_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado. Faça login como barbeiro.';
  END IF;

  IF length(v_clean_reason) < 3 THEN
    RAISE EXCEPTION 'Informe o motivo do cancelamento.';
  END IF;

  SELECT * INTO v_appt
  FROM public.appointments
  WHERE id = p_appointment_id
    AND barber_id = v_barber_id
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Agendamento não encontrado na sua agenda.';
  END IF;

  IF coalesce(p_suggest_new, false) THEN
    IF p_suggested_date IS NULL OR p_suggested_start_time IS NULL THEN
      RAISE EXCEPTION 'Selecione a nova data e horário sugeridos.';
    END IF;

    v_dow := EXTRACT(DOW FROM p_suggested_date)::int;
    IF v_dow = 1 THEN
      RAISE EXCEPTION 'A barbearia não funciona às segundas-feiras.';
    ELSIF v_dow = 0 THEN
      v_close_time := '13:00'::time;
    ELSE
      v_close_time := '21:00'::time;
    END IF;

    v_sug_end := p_suggested_start_time + make_interval(mins => v_appt.total_duration_minutes);
    IF p_suggested_start_time < '09:00'::time OR v_sug_end > v_close_time THEN
      RAISE EXCEPTION 'O horário sugerido ultrapassa o expediente da barbearia.';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.appointments a
      WHERE a.barber_id = v_barber_id
        AND a.id <> v_appt.id
        AND a.appointment_date = p_suggested_date
        AND a.status = 'confirmed'
        AND a.start_time < v_sug_end
        AND a.end_time > p_suggested_start_time
    ) OR EXISTS (
      SELECT 1 FROM public.blocked_slots bl
      WHERE bl.barber_id = v_barber_id
        AND bl.blocked_date = p_suggested_date
        AND bl.start_time < v_sug_end
        AND bl.end_time > p_suggested_start_time
    ) THEN
      RAISE EXCEPTION 'O horário sugerido já está ocupado ou bloqueado na sua agenda.';
    END IF;

    UPDATE public.appointments
    SET status = 'reschedule_suggested',
        cancel_reason = v_clean_reason,
        cancelled_at = now(),
        suggested_date = p_suggested_date,
        suggested_start_time = p_suggested_start_time,
        suggested_end_time = v_sug_end,
        reschedule_accepted = NULL,
        reschedule_responded_at = NULL
    WHERE id = v_appt.id;
  ELSE
    UPDATE public.appointments
    SET status = 'cancelled_by_barber',
        cancel_reason = v_clean_reason,
        cancelled_at = now(),
        suggested_date = NULL,
        suggested_start_time = NULL,
        suggested_end_time = NULL
    WHERE id = v_appt.id;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'status', CASE WHEN coalesce(p_suggest_new, false) THEN 'reschedule_suggested' ELSE 'cancelled_by_barber' END,
    'suggested_date', p_suggested_date,
    'suggested_start_time', CASE WHEN p_suggested_start_time IS NOT NULL THEN to_char(p_suggested_start_time, 'HH24:MI') ELSE NULL END,
    'suggested_end_time', CASE WHEN v_sug_end IS NOT NULL THEN to_char(v_sug_end, 'HH24:MI') ELSE NULL END
  );
END;
$$;

-- Permissions on RPCs
GRANT EXECUTE ON FUNCTION public.lookup_client_by_phone(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.identify_client(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_barber_busy_slots(uuid, date) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_barbers_availability_overview(date) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_client_appointments(uuid, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_client_appointment(uuid, text, uuid, uuid[], date, time, boolean, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.client_cancel_appointment(uuid, text, uuid, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.client_respond_reschedule(uuid, text, uuid, boolean) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.barber_complete_appointment(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.barber_cancel_or_suggest_appointment(uuid, text, boolean, date, time) TO authenticated;

-- ============================================================================
-- 6. Enable Realtime Publication
-- ============================================================================
ALTER PUBLICATION supabase_realtime ADD TABLE
  public.barbers,
  public.services,
  public.appointments,
  public.sales,
  public.barber_expenses,
  public.blocked_slots;
