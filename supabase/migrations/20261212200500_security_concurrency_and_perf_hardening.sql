-- ============================================================================
-- Iris Barber — Security, Concurrency, Privacy & Performance Hardening Migration
-- Covers: C2 (Invisible Device Token + Max 3 for_other), C3 (btree_gist + locks),
--         A2 (Status Transitions), A4 (barbers_public + immutable columns),
--         M2 (Clients Radar RPC), M3 (sales idempotency_key),
--         M4 (Numeric CHECK bounds), B1 (Indexes), B4 (REVOKE helper grants)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;

-- ----------------------------------------------------------------------------
-- B1. Index cleanup & FK covering index
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_appointment_services_service_id
  ON public.appointment_services(service_id);

DROP INDEX IF EXISTS public.idx_clients_phone_digits;

-- ----------------------------------------------------------------------------
-- M3. Idempotency key for walk-in / manual sales
-- ----------------------------------------------------------------------------
ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS idempotency_key uuid UNIQUE;

-- ----------------------------------------------------------------------------
-- M4. Realistic numeric CHECK bounds
-- ----------------------------------------------------------------------------
ALTER TABLE public.sales
  DROP CONSTRAINT IF EXISTS sales_amount_check,
  ADD CONSTRAINT sales_amount_check CHECK (amount > 0 AND amount <= 20000);

ALTER TABLE public.barber_expenses
  DROP CONSTRAINT IF EXISTS barber_expenses_amount_check,
  ADD CONSTRAINT barber_expenses_amount_check CHECK (amount > 0 AND amount <= 20000);

ALTER TABLE public.services
  DROP CONSTRAINT IF EXISTS services_price_check,
  ADD CONSTRAINT services_price_check CHECK (price >= 0 AND price <= 5000);

ALTER TABLE public.barber_financial_settings
  DROP CONSTRAINT IF EXISTS barber_financial_settings_monthly_goal_check,
  ADD CONSTRAINT barber_financial_settings_monthly_goal_check CHECK (monthly_goal >= 0 AND monthly_goal <= 500000);

-- ----------------------------------------------------------------------------
-- C3. Physical anti-overlap Exclusion Constraint on appointments (btree_gist)
-- ----------------------------------------------------------------------------
ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS slot_range tsrange
  GENERATED ALWAYS AS (
    tsrange((appointment_date + start_time), (appointment_date + end_time), '[)')
  ) STORED;

ALTER TABLE public.appointments
  DROP CONSTRAINT IF EXISTS excl_appointments_no_barber_overlap;

ALTER TABLE public.appointments
  ADD CONSTRAINT excl_appointments_no_barber_overlap
  EXCLUDE USING gist (
    barber_id extensions.gist_uuid_ops WITH =,
    slot_range WITH &&
  )
  WHERE (status = 'confirmed');

-- ----------------------------------------------------------------------------
-- A4. Hide barbers.email & barbers.user_id from anon + guard immutable columns
-- ----------------------------------------------------------------------------
REVOKE SELECT ON public.barbers FROM anon;
GRANT SELECT (
  id, name, instagram, avatar_url, bio, specialty, is_active, display_order, created_at, updated_at
) ON public.barbers TO anon;

CREATE OR REPLACE VIEW public.barbers_public
WITH (security_invoker = true) AS
SELECT
  id,
  name,
  instagram,
  avatar_url,
  bio,
  specialty,
  is_active,
  display_order
FROM public.barbers;

GRANT SELECT ON public.barbers_public TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.guard_barber_immutable_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF current_setting('role', true) = 'authenticated' THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.email IS DISTINCT FROM OLD.email
       OR NEW.is_active IS DISTINCT FROM OLD.is_active
       OR NEW.display_order IS DISTINCT FROM OLD.display_order
    THEN
      RAISE EXCEPTION 'Operação não permitida: campos administrativos do perfil não podem ser alterados.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_barber_immutable_columns() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_barber_immutable_columns ON public.barbers;
CREATE TRIGGER trg_guard_barber_immutable_columns
BEFORE UPDATE ON public.barbers
FOR EACH ROW EXECUTE FUNCTION public.guard_barber_immutable_columns();

-- ----------------------------------------------------------------------------
-- C2. Invisible Device Session Token Table + Appointments Ownership Binding
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.client_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  is_owner boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_client_sessions_client_id
  ON public.client_sessions(client_id);

ALTER TABLE public.client_sessions ENABLE ROW LEVEL SECURITY;
-- No direct policies on client_sessions: accessed strictly by SECURITY DEFINER RPCs.

ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS created_by_session_id uuid REFERENCES public.client_sessions(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_appointments_created_by_session
  ON public.appointments(created_by_session_id)
  WHERE created_by_session_id IS NOT NULL;

-- Drop old client RPC signatures so PostgREST exposes clean non-overloaded signatures
DROP FUNCTION IF EXISTS public.lookup_client_by_phone(text);
DROP FUNCTION IF EXISTS public.identify_client(text, text);
DROP FUNCTION IF EXISTS public.get_client_appointments(uuid, text);
DROP FUNCTION IF EXISTS public.create_client_appointment(uuid, text, uuid, uuid[], date, time, boolean, text, text, text);
DROP FUNCTION IF EXISTS public.client_cancel_appointment(uuid, text, uuid, text);
DROP FUNCTION IF EXISTS public.client_respond_reschedule(uuid, text, uuid, boolean);

-- Helper: resolve valid client session row by client_id + phone + raw token
CREATE OR REPLACE FUNCTION public._resolve_client_session(
  p_client_id uuid,
  p_phone text,
  p_session_token text
)
RETURNS public.client_sessions
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_digits text := public.normalize_br_phone(p_phone);
  v_hash text;
  v_sess public.client_sessions%ROWTYPE;
BEGIN
  IF p_client_id IS NULL OR length(trim(coalesce(p_session_token, ''))) < 16 THEN
    RETURN NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.clients c
    WHERE c.id = p_client_id AND c.phone_digits = v_digits
  ) THEN
    RETURN NULL;
  END IF;

  v_hash := encode(extensions.digest(trim(p_session_token), 'sha256'), 'hex');

  SELECT * INTO v_sess
  FROM public.client_sessions cs
  WHERE cs.client_id = p_client_id
    AND cs.token_hash = v_hash
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  RETURN v_sess;
END;
$$;

REVOKE ALL ON FUNCTION public._resolve_client_session(uuid, text, text) FROM PUBLIC, anon, authenticated;

-- C2.1 PII-free phone lookup (returns ONLY exists boolean, zero PII!)
CREATE OR REPLACE FUNCTION public.lookup_client_by_phone(p_phone text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_digits text := public.normalize_br_phone(p_phone);
  v_exists boolean := false;
BEGIN
  IF length(v_digits) < 10 THEN
    RETURN jsonb_build_object('exists', false);
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.clients WHERE phone_digits = v_digits
  ) INTO v_exists;

  RETURN jsonb_build_object('exists', v_exists);
END;
$$;

-- C2.2 Identify or register client with Invisible Device Session Token
CREATE OR REPLACE FUNCTION public.identify_client(
  p_name text,
  p_phone text,
  p_session_token text DEFAULT NULL,
  p_is_demo_shortcut boolean DEFAULT false
)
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
  v_sess public.client_sessions%ROWTYPE;
  v_raw_token text;
  v_hash text;
  v_is_demo_client boolean := false;
BEGIN
  IF length(v_digits) NOT IN (10, 11) THEN
    RAISE EXCEPTION 'Informe um número de WhatsApp válido com DDD.';
  END IF;

  IF length(v_clean_name) < 3 THEN
    RAISE EXCEPTION 'Informe seu nome e sobrenome.';
  END IF;

  v_formatted_phone := public.format_br_phone(v_digits);
  v_is_demo_client := coalesce(p_is_demo_shortcut, false) AND v_digits IN ('21998881122', '21997773344');

  SELECT * INTO v_client
  FROM public.clients
  WHERE phone_digits = v_digits
  LIMIT 1;

  IF NOT FOUND THEN
    -- Brand-new client: register and issue owner device token
    INSERT INTO public.clients (name, phone, phone_digits)
    VALUES (v_clean_name, v_formatted_phone, v_digits)
    RETURNING * INTO v_client;

    v_raw_token := encode(extensions.gen_random_bytes(32), 'hex');
    v_hash := encode(extensions.digest(v_raw_token, 'sha256'), 'hex');

    INSERT INTO public.client_sessions (client_id, token_hash, is_owner)
    VALUES (v_client.id, v_hash, true)
    RETURNING * INTO v_sess;

    RETURN jsonb_build_object(
      'id', v_client.id,
      'name', v_client.name,
      'phone', v_client.phone,
      'phone_digits', v_client.phone_digits,
      'is_returning', false,
      'is_owner', true,
      'session_token', v_raw_token,
      'created_at', v_client.created_at
    );
  END IF;

  -- Existing client: check if caller already presents a valid device session token
  IF length(trim(coalesce(p_session_token, ''))) >= 16 THEN
    v_hash := encode(extensions.digest(trim(p_session_token), 'sha256'), 'hex');
    SELECT * INTO v_sess
    FROM public.client_sessions cs
    WHERE cs.client_id = v_client.id
      AND cs.token_hash = v_hash
    LIMIT 1;

    IF FOUND THEN
      UPDATE public.client_sessions SET last_seen_at = now() WHERE id = v_sess.id;

      IF v_sess.is_owner THEN
        -- Legitimate owner device may update own display name
        IF lower(v_clean_name) IS DISTINCT FROM lower(v_client.name) THEN
          UPDATE public.clients
          SET name = v_clean_name, phone = v_formatted_phone
          WHERE id = v_client.id
          RETURNING * INTO v_client;
        END IF;

        RETURN jsonb_build_object(
          'id', v_client.id,
          'name', v_client.name,
          'phone', v_client.phone,
          'phone_digits', v_client.phone_digits,
          'is_returning', true,
          'is_owner', true,
          'session_token', trim(p_session_token),
          'created_at', v_client.created_at
        );
      ELSE
        -- Existing guest/secondary device: keep isolated, never reveal real registered name
        RETURN jsonb_build_object(
          'id', v_client.id,
          'name', v_clean_name,
          'phone', v_formatted_phone,
          'phone_digits', v_digits,
          'is_returning', false,
          'is_owner', false,
          'session_token', trim(p_session_token),
          'created_at', v_client.created_at
        );
      END IF;
    END IF;
  END IF;

  -- Demo showcase shortcut ONLY for the 2 fictional seeded demo clients
  IF v_is_demo_client THEN
    v_raw_token := encode(extensions.gen_random_bytes(32), 'hex');
    v_hash := encode(extensions.digest(v_raw_token, 'sha256'), 'hex');

    INSERT INTO public.client_sessions (client_id, token_hash, is_owner)
    VALUES (v_client.id, v_hash, true)
    RETURNING * INTO v_sess;

    RETURN jsonb_build_object(
      'id', v_client.id,
      'name', v_client.name,
      'phone', v_client.phone,
      'phone_digits', v_client.phone_digits,
      'is_returning', true,
      'is_owner', true,
      'session_token', v_raw_token,
      'created_at', v_client.created_at
    );
  END IF;

  -- Different device typing an already-registered phone without valid token:
  -- DO NOT reveal real name, DO NOT overwrite clients.name, DO NOT grant access to past history.
  v_raw_token := encode(extensions.gen_random_bytes(32), 'hex');
  v_hash := encode(extensions.digest(v_raw_token, 'sha256'), 'hex');

  INSERT INTO public.client_sessions (client_id, token_hash, is_owner)
  VALUES (v_client.id, v_hash, false)
  RETURNING * INTO v_sess;

  RETURN jsonb_build_object(
    'id', v_client.id,
    'name', v_clean_name,
    'phone', v_formatted_phone,
    'phone_digits', v_digits,
    'is_returning', false,
    'is_owner', false,
    'session_token', v_raw_token,
    'created_at', now()
  );
END;
$$;

-- C2.3 Token-scoped client appointments query
CREATE OR REPLACE FUNCTION public.get_client_appointments(
  p_client_id uuid,
  p_phone text,
  p_session_token text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sess public.client_sessions%ROWTYPE;
  v_result jsonb;
BEGIN
  v_sess := public._resolve_client_session(p_client_id, p_phone, p_session_token);
  IF v_sess.id IS NULL THEN
    RAISE EXCEPTION 'Sessão de cliente inválida ou expirada. Identifique-se novamente.';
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
  WHERE a.client_id = p_client_id
    AND (v_sess.is_owner = true OR a.created_by_session_id = v_sess.id);

  RETURN v_result;
END;
$$;

-- C2.4 + C3 Create Client Appointment with Device Token, Advisory Locks, Max 3 for_other & Exclusion Guard
CREATE OR REPLACE FUNCTION public.create_client_appointment(
  p_client_id uuid,
  p_phone text,
  p_session_token text,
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
  v_sess public.client_sessions%ROWTYPE;
  v_today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_now_time time := (now() AT TIME ZONE 'America/Sao_Paulo')::time;
  v_dow int := EXTRACT(DOW FROM p_date)::int;
  v_open_time time := '09:00'::time;
  v_close_time time;
  v_total_price numeric(10,2) := 0;
  v_total_duration int := 0;
  v_service_count int := 0;
  v_end_time time;
  v_existing_appt public.appointments%ROWTYPE;
  v_existing_json jsonb;
  v_for_other_count int := 0;
  v_new_id uuid;
  v_created_json jsonb;
BEGIN
  -- 1. Validate device session token
  v_sess := public._resolve_client_session(p_client_id, p_phone, p_session_token);
  IF v_sess.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_CLIENT', 'message', 'Sessão inválida. Identifique-se novamente.');
  END IF;

  -- Deterministic advisory locks (always client -> barber+date to prevent deadlocks)
  PERFORM pg_advisory_xact_lock(hashtext('iris:client:' || p_client_id::text));
  PERFORM pg_advisory_xact_lock(hashtext('iris:barber:' || p_barber_id::text || ':' || p_date::text));

  -- 2. Validate beneficiary & max 3 active for_other limit
  IF coalesce(p_for_other, false) = true THEN
    IF length(trim(coalesce(p_beneficiary_name, ''))) < 2 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'BENEFICIARY_REQUIRED', 'message', 'Informe o nome da pessoa para quem é o corte.');
    END IF;

    SELECT count(*)::int INTO v_for_other_count
    FROM public.appointments a
    WHERE a.client_id = p_client_id
      AND a.for_other = true
      AND a.status IN ('confirmed', 'reschedule_suggested')
      AND (
        a.status = 'reschedule_suggested'
        OR a.appointment_date > v_today
        OR (a.appointment_date = v_today AND a.end_time > v_now_time)
      );

    IF v_for_other_count >= 3 THEN
      RETURN jsonb_build_object(
        'ok', false,
        'code', 'MAX_FOR_OTHER_REACHED',
        'message', 'Limite atingido: você pode manter no máximo 3 agendamentos ativos para outras pessoas ao mesmo tempo. Conclua ou cancele um deles para agendar outro.'
      );
    END IF;
  END IF;

  -- 3. Critical Anti-Duplicity Check when booking for self
  IF coalesce(p_for_other, false) = false THEN
    SELECT a.* INTO v_existing_appt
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

    IF FOUND THEN
      -- Privacy guard: only expose existing appointment details if this device owns it
      IF v_sess.is_owner OR v_existing_appt.created_by_session_id = v_sess.id THEN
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
        WHERE a.id = v_existing_appt.id;

        RETURN jsonb_build_object(
          'ok', false,
          'code', 'DUPLICATE_SELF_APPOINTMENT',
          'message', 'Você já possui um agendamento ativo para você mesmo.',
          'existing_appointment', v_existing_json
        );
      ELSE
        RETURN jsonb_build_object(
          'ok', false,
          'code', 'DUPLICATE_SELF_APPOINTMENT_PRIVATE',
          'message', 'Já existe um agendamento ativo vinculado a este número. Se o corte for para outra pessoa, ative a opção "Agendar para outra pessoa".'
        );
      END IF;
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

  -- 6. Validate Slot Availability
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

  -- 7. Insert Appointment bound to creating device session
  BEGIN
    INSERT INTO public.appointments (
      barber_id,
      client_id,
      created_by_session_id,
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
      v_sess.id,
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
  EXCEPTION
    WHEN exclusion_violation THEN
      RETURN jsonb_build_object('ok', false, 'code', 'SLOT_UNAVAILABLE', 'message', 'Este horário acabou de ser reservado por outro cliente. Escolha outro horário livre.');
  END;

  INSERT INTO public.appointment_services (appointment_id, service_id, service_name, price, duration_minutes)
  SELECT v_new_id, s.id, s.name, s.price, s.duration_minutes
  FROM public.services s
  WHERE s.barber_id = p_barber_id
    AND s.is_active = true
    AND s.id = ANY(p_service_ids)
  ORDER BY s.sort_order ASC, s.name ASC;

  SELECT elem INTO v_created_json
  FROM jsonb_array_elements(public.get_client_appointments(p_client_id, p_phone, p_session_token)) AS elem
  WHERE (elem->>'id')::uuid = v_new_id
  LIMIT 1;

  RETURN jsonb_build_object(
    'ok', true,
    'appointment', v_created_json
  );
END;
$$;

-- C2.5 Token-scoped client cancel appointment
CREATE OR REPLACE FUNCTION public.client_cancel_appointment(
  p_client_id uuid,
  p_phone text,
  p_session_token text,
  p_appointment_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sess public.client_sessions%ROWTYPE;
BEGIN
  v_sess := public._resolve_client_session(p_client_id, p_phone, p_session_token);
  IF v_sess.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Sessão de cliente inválida.');
  END IF;

  UPDATE public.appointments
  SET status = 'cancelled_by_client',
      cancel_reason = coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Cancelado pelo cliente'),
      cancelled_at = now()
  WHERE id = p_appointment_id
    AND client_id = p_client_id
    AND status IN ('confirmed', 'reschedule_suggested')
    AND (v_sess.is_owner = true OR created_by_session_id = v_sess.id);

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Agendamento não encontrado, já encerrado ou pertencente a outro dispositivo.');
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- C2.6 + C3 Token-scoped client respond reschedule with advisory locks & exclusion guard
CREATE OR REPLACE FUNCTION public.client_respond_reschedule(
  p_client_id uuid,
  p_phone text,
  p_session_token text,
  p_appointment_id uuid,
  p_accept boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sess public.client_sessions%ROWTYPE;
  v_today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_now_time time := (now() AT TIME ZONE 'America/Sao_Paulo')::time;
  v_appt public.appointments%ROWTYPE;
BEGIN
  v_sess := public._resolve_client_session(p_client_id, p_phone, p_session_token);
  IF v_sess.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Sessão de cliente inválida.');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('iris:client:' || p_client_id::text));

  SELECT * INTO v_appt
  FROM public.appointments
  WHERE id = p_appointment_id
    AND client_id = p_client_id
    AND status = 'reschedule_suggested'
    AND (v_sess.is_owner = true OR created_by_session_id = v_sess.id)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Proposta de remarcação não encontrada ou pertencente a outro dispositivo.');
  END IF;

  IF p_accept THEN
    IF v_appt.suggested_date IS NULL OR v_appt.suggested_start_time IS NULL OR v_appt.suggested_end_time IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'message', 'Horário sugerido inválido.');
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext('iris:barber:' || v_appt.barber_id::text || ':' || v_appt.suggested_date::text));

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

    BEGIN
      UPDATE public.appointments
      SET appointment_date = v_appt.suggested_date,
          start_time = v_appt.suggested_start_time,
          end_time = v_appt.suggested_end_time,
          status = 'confirmed',
          reschedule_accepted = true,
          reschedule_responded_at = now()
      WHERE id = v_appt.id;
    EXCEPTION
      WHEN exclusion_violation THEN
        RETURN jsonb_build_object(
          'ok', false,
          'message', 'O horário sugerido acabou de ser ocupado. Faça um novo agendamento.'
        );
    END;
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

-- ----------------------------------------------------------------------------
-- A2. Strict Status Transition Guards in Barber RPCs
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.barber_complete_appointment(
  p_appointment_id uuid,
  p_payment_method text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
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
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Agendamento não encontrado na sua agenda.';
  END IF;

  IF v_appt.status <> 'confirmed' THEN
    RAISE EXCEPTION 'Apenas agendamentos confirmados podem ser concluídos. Este horário já foi encerrado ou cancelado.';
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

CREATE OR REPLACE FUNCTION public.barber_cancel_or_suggest_appointment(
  p_appointment_id uuid,
  p_reason text,
  p_suggest_new boolean DEFAULT false,
  p_suggested_date date DEFAULT NULL,
  p_suggested_start_time time DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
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
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Agendamento não encontrado na sua agenda.';
  END IF;

  IF v_appt.status NOT IN ('confirmed', 'reschedule_suggested') THEN
    RAISE EXCEPTION 'Não é possível cancelar ou remarcar um agendamento já concluído ou cancelado.';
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

-- ----------------------------------------------------------------------------
-- M2. Aggregated Barber Clients Radar RPC (GROUP BY client_id in Postgres)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_barber_clients_radar()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_barber_id uuid := public.get_my_barber_id();
  v_today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_result jsonb;
BEGIN
  IF v_barber_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado. Faça login como barbeiro.';
  END IF;

  SELECT coalesce(jsonb_agg(client_row ORDER BY active_count DESC, completed_count DESC, total_spent DESC), '[]'::jsonb)
  INTO v_result
  FROM (
    SELECT
      c.id AS client_id,
      c.name,
      c.phone,
      count(*) FILTER (
        WHERE a.status IN ('confirmed', 'reschedule_suggested') AND a.appointment_date >= v_today
      )::int AS active_count,
      count(*) FILTER (WHERE a.status = 'completed')::int AS completed_count,
      count(*) FILTER (WHERE a.status IN ('cancelled_by_client', 'cancelled_by_barber'))::int AS cancelled_count,
      coalesce(sum(a.total_price) FILTER (WHERE a.status = 'completed'), 0)::numeric(10,2) AS total_spent,
      coalesce((
        SELECT jsonb_agg(rec ORDER BY rec_date DESC, rec_time DESC)
        FROM (
          SELECT
            a2.appointment_date AS rec_date,
            a2.start_time AS rec_time,
            jsonb_build_object(
              'id', a2.id,
              'appointment_date', a2.appointment_date,
              'start_time', to_char(a2.start_time, 'HH24:MI'),
              'end_time', to_char(a2.end_time, 'HH24:MI'),
              'total_price', a2.total_price,
              'status', a2.status,
              'for_other', a2.for_other,
              'beneficiary_name', a2.beneficiary_name,
              'beneficiary_relation', a2.beneficiary_relation,
              'services_summary', coalesce((
                SELECT string_agg(aps.service_name, ' + ')
                FROM public.appointment_services aps
                WHERE aps.appointment_id = a2.id
              ), 'Atendimento')
            ) AS rec
          FROM public.appointments a2
          WHERE a2.barber_id = v_barber_id
            AND a2.client_id = c.id
          ORDER BY a2.appointment_date DESC, a2.start_time DESC
          LIMIT 25
        ) recent_sub
      ), '[]'::jsonb) AS recent_records
    FROM public.appointments a
    JOIN public.clients c ON c.id = a.client_id
    WHERE a.barber_id = v_barber_id
    GROUP BY c.id, c.name, c.phone
  ) client_row;

  RETURN v_result;
END;
$$;

-- ----------------------------------------------------------------------------
-- B4. Harden Function Grants
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_my_barber_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_barber_id() TO authenticated;

REVOKE ALL ON FUNCTION public.get_barber_clients_radar() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_barber_clients_radar() TO authenticated;

REVOKE ALL ON FUNCTION public.barber_complete_appointment(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.barber_complete_appointment(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.barber_cancel_or_suggest_appointment(uuid, text, boolean, date, time) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.barber_cancel_or_suggest_appointment(uuid, text, boolean, date, time) TO authenticated;

GRANT EXECUTE ON FUNCTION public.lookup_client_by_phone(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.identify_client(text, text, text, boolean) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_client_appointments(uuid, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_client_appointment(uuid, text, text, uuid, uuid[], date, time, boolean, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.client_cancel_appointment(uuid, text, text, uuid, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.client_respond_reschedule(uuid, text, text, uuid, boolean) TO anon, authenticated;
