-- ============================================================================
-- Iris Barber — Realistic Seed: Clients, Past/Current Month Sales, Expenses & Agenda
-- ============================================================================

DO $$
DECLARE
  v_today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_prev_month_start date := date_trunc('month', (now() AT TIME ZONE 'America/Sao_Paulo')::date - interval '1 month')::date;
  v_curr_month_start date := date_trunc('month', (now() AT TIME ZONE 'America/Sao_Paulo')::date)::date;
  v_next_open_1 date;
  v_next_open_2 date;
  v_d date;
  v_barber RECORD;
  v_barber_idx int := 0;
  v_client_ids uuid[];
  v_client_names text[];
  v_c_id uuid;
  v_svc_degrade RECORD;
  v_svc_combo RECORD;
  v_svc_barba RECORD;
  v_svc_reflexo RECORD;
  v_svc_nevou RECORD;
  v_svc_sobrancelha RECORD;
  v_svc_infantil RECORD;
  v_chosen_svc RECORD;
  v_appt_id uuid;
  v_pay text;
  v_slot_time time;
  v_day_counter int;
  v_sale_idx int;
  c_rec RECORD;
BEGIN
  -- Guard against re-running if sales already seeded
  IF EXISTS (SELECT 1 FROM public.sales LIMIT 1) THEN
    RETURN;
  END IF;

  -- 1. Insert 30 Realistic Clients from RJ / Baixada Fluminense
  FOR c_rec IN
    SELECT * FROM (VALUES
      ('Lucas Almeida',      '(21) 99888-1122', '21998881122'),
      ('Matheus Ribeiro',    '(21) 99777-3344', '21997773344'),
      ('Bruno Ferreira',     '(21) 99654-2109', '21996542109'),
      ('Rafael Costa',       '(21) 98812-4501', '21988124501'),
      ('Pedro Henrique',     '(21) 99123-8840', '21991238840'),
      ('Gabriel Souza',      '(21) 99410-7721', '21994107721'),
      ('Thiago Oliveira',    '(21) 98745-3390', '21987453390'),
      ('João Victor Silva',  '(21) 99201-6612', '21992016612'),
      ('Carlos Eduardo',     '(21) 98533-1904', '21985331904'),
      ('Felipe Martins',     '(21) 99318-5507', '21993185507'),
      ('André Luiz Gomes',   '(21) 98190-4428', '21981904428'),
      ('Diego Santos',       '(21) 99502-7183', '21995027183'),
      ('Rodrigo Lima',       '(21) 98677-2315', '21986772315'),
      ('Gustavo Barros',     '(21) 99044-8926', '21990448926'),
      ('Leonardo Rocha',     '(21) 98411-9032', '21984119032'),
      ('Vinícius Azevedo',   '(21) 99705-6149', '21997056149'),
      ('Marcelo Teixeira',   '(21) 98329-7410', '21983297410'),
      ('Caio Mendes',        '(21) 99814-3205', '21998143205'),
      ('Daniel Cardoso',     '(21) 98950-1187', '21989501187'),
      ('Eduardo Nogueira',   '(21) 99167-4823', '21991674823'),
      ('Henrique Batista',   '(21) 98240-5931', '21982405931'),
      ('Igor Cavalcanti',    '(21) 99488-2074', '21994882074'),
      ('Leandro Moreira',    '(21) 98703-6598', '21987036598'),
      ('Murilo Santana',     '(21) 99619-8342', '21996198342'),
      ('Nathan Correia',     '(21) 98562-9714', '21985629714'),
      ('Otávio Pires',       '(21) 99371-4056', '21993714056'),
      ('Patrick Moraes',     '(21) 98115-7289', '21981157289'),
      ('Renan Figueiredo',   '(21) 99284-3617', '21992843617'),
      ('Samuel Monteiro',    '(21) 98896-5403', '21988965403'),
      ('Wesley Pacheco',     '(21) 99543-1890', '21995431890')
    ) AS t(name, phone, digits)
  LOOP
    INSERT INTO public.clients (name, phone, phone_digits)
    VALUES (c_rec.name, c_rec.phone, c_rec.digits)
    ON CONFLICT (phone_digits) DO UPDATE SET name = EXCLUDED.name
    RETURNING id INTO v_c_id;

    v_client_ids := array_append(v_client_ids, v_c_id);
    v_client_names := array_append(v_client_names, c_rec.name);
  END LOOP;

  -- Compute next 2 open dates after v_today (skipping Mondays where DOW = 1)
  v_next_open_1 := v_today + 1;
  IF EXTRACT(DOW FROM v_next_open_1)::int = 1 THEN
    v_next_open_1 := v_next_open_1 + 1;
  END IF;

  v_next_open_2 := v_next_open_1 + 1;
  IF EXTRACT(DOW FROM v_next_open_2)::int = 1 THEN
    v_next_open_2 := v_next_open_2 + 1;
  END IF;

  -- 2. Populate History, Today's Cash Register, Expenses & Upcoming Agenda for Each Barber
  FOR v_barber IN
    SELECT * FROM public.barbers ORDER BY display_order ASC
  LOOP
    v_barber_idx := v_barber_idx + 1;

    SELECT * INTO v_svc_degrade     FROM public.services WHERE barber_id = v_barber.id AND sort_order = 1 LIMIT 1;
    SELECT * INTO v_svc_combo       FROM public.services WHERE barber_id = v_barber.id AND sort_order = 2 LIMIT 1;
    SELECT * INTO v_svc_barba       FROM public.services WHERE barber_id = v_barber.id AND sort_order = 3 LIMIT 1;
    SELECT * INTO v_svc_reflexo     FROM public.services WHERE barber_id = v_barber.id AND sort_order = 4 LIMIT 1;
    SELECT * INTO v_svc_nevou       FROM public.services WHERE barber_id = v_barber.id AND sort_order = 5 LIMIT 1;
    SELECT * INTO v_svc_sobrancelha FROM public.services WHERE barber_id = v_barber.id AND sort_order = 6 LIMIT 1;
    SELECT * INTO v_svc_infantil    FROM public.services WHERE barber_id = v_barber.id AND sort_order = 7 LIMIT 1;

    -- 2.A Previous Month Completed Appointments & Sales (18 sales across working days)
    v_day_counter := 0;
    v_d := v_prev_month_start + 1;
    WHILE v_d < v_curr_month_start AND v_day_counter < 18 LOOP
      IF EXTRACT(DOW FROM v_d)::int <> 1 THEN
        v_day_counter := v_day_counter + 1;
        v_c_id := v_client_ids[((v_barber_idx * 4 + v_day_counter) % 30) + 1];

        CASE (v_day_counter + v_barber_idx) % 6
          WHEN 0 THEN v_chosen_svc := v_svc_combo;
          WHEN 1 THEN v_chosen_svc := v_svc_degrade;
          WHEN 2 THEN v_chosen_svc := v_svc_reflexo;
          WHEN 3 THEN v_chosen_svc := v_svc_nevou;
          WHEN 4 THEN v_chosen_svc := v_svc_barba;
          ELSE v_chosen_svc := v_svc_degrade;
        END CASE;

        v_pay := CASE (v_day_counter % 3) WHEN 0 THEN 'pix' WHEN 1 THEN 'card' ELSE 'cash' END;
        v_slot_time := ('09:30'::time + make_interval(hours => (v_day_counter % 3)));

        INSERT INTO public.appointments (
          barber_id, client_id, appointment_date, start_time, end_time,
          total_duration_minutes, total_price, for_other, status, completed_at
        ) VALUES (
          v_barber.id, v_c_id, v_d, v_slot_time,
          v_slot_time + make_interval(mins => v_chosen_svc.duration_minutes),
          v_chosen_svc.duration_minutes, v_chosen_svc.price, false, 'completed',
          (v_d::text || ' ' || to_char(v_slot_time, 'HH24:MI:SS') || '-03')::timestamptz
        ) RETURNING id INTO v_appt_id;

        INSERT INTO public.appointment_services (appointment_id, service_id, service_name, price, duration_minutes)
        VALUES (v_appt_id, v_chosen_svc.id, v_chosen_svc.name, v_chosen_svc.price, v_chosen_svc.duration_minutes);

        INSERT INTO public.sales (
          barber_id, appointment_id, client_id, client_name,
          sale_date, sale_time, items_summary, items_json, amount, payment_method, sale_type
        ) VALUES (
          v_barber.id,
          v_appt_id,
          v_c_id,
          v_client_names[((v_barber_idx * 4 + v_day_counter) % 30) + 1],
          v_d,
          v_slot_time,
          v_chosen_svc.name,
          jsonb_build_array(jsonb_build_object('name', v_chosen_svc.name, 'price', v_chosen_svc.price, 'category', 'service')),
          v_chosen_svc.price,
          v_pay,
          'appointment'
        );
      END IF;
      v_d := v_d + 1;
    END LOOP;

    -- Previous Month Expenses
    INSERT INTO public.barber_expenses (barber_id, expense_date, description, category, amount)
    VALUES
      (v_barber.id, v_prev_month_start + 5, 'Caixas de lâminas, gola higiênica e álcool 70%', 'insumos', 85.00),
      (v_barber.id, v_prev_month_start + 18, 'Pomadas finalizadoras, pó modelador e pós-barba', 'produtos', 110.00);

    -- 2.B Current Month Past Days (from 1st of month up to yesterday: 2 sales per open day so current month leads previous month!)
    v_d := v_curr_month_start;
    v_day_counter := 0;
    WHILE v_d < v_today LOOP
      IF EXTRACT(DOW FROM v_d)::int <> 1 THEN
        FOR v_sale_idx IN 1..2 LOOP
          v_day_counter := v_day_counter + 1;
          v_c_id := v_client_ids[((v_barber_idx * 5 + v_day_counter) % 30) + 1];

          CASE (v_day_counter + v_barber_idx) % 7
            WHEN 0 THEN v_chosen_svc := v_svc_nevou;
            WHEN 1 THEN v_chosen_svc := v_svc_combo;
            WHEN 2 THEN v_chosen_svc := v_svc_degrade;
            WHEN 3 THEN v_chosen_svc := v_svc_reflexo;
            WHEN 4 THEN v_chosen_svc := v_svc_combo;
            WHEN 5 THEN v_chosen_svc := v_svc_infantil;
            ELSE v_chosen_svc := v_svc_degrade;
          END CASE;

          v_pay := CASE ((v_day_counter + v_sale_idx) % 4)
            WHEN 0 THEN 'pix'
            WHEN 1 THEN 'pix'
            WHEN 2 THEN 'card'
            ELSE 'cash'
          END;

          v_slot_time := CASE WHEN v_sale_idx = 1 THEN '10:00'::time ELSE '11:30'::time END;

          INSERT INTO public.appointments (
            barber_id, client_id, appointment_date, start_time, end_time,
            total_duration_minutes, total_price, for_other, status, completed_at
          ) VALUES (
            v_barber.id, v_c_id, v_d, v_slot_time,
            v_slot_time + make_interval(mins => v_chosen_svc.duration_minutes),
            v_chosen_svc.duration_minutes, v_chosen_svc.price, false, 'completed',
            (v_d::text || ' ' || to_char(v_slot_time, 'HH24:MI:SS') || '-03')::timestamptz
          ) RETURNING id INTO v_appt_id;

          INSERT INTO public.appointment_services (appointment_id, service_id, service_name, price, duration_minutes)
          VALUES (v_appt_id, v_chosen_svc.id, v_chosen_svc.name, v_chosen_svc.price, v_chosen_svc.duration_minutes);

          INSERT INTO public.sales (
            barber_id, appointment_id, client_id, client_name,
            sale_date, sale_time, items_summary, items_json, amount, payment_method, sale_type
          ) VALUES (
            v_barber.id,
            v_appt_id,
            v_c_id,
            v_client_names[((v_barber_idx * 5 + v_day_counter) % 30) + 1],
            v_d,
            v_slot_time,
            v_chosen_svc.name,
            jsonb_build_array(jsonb_build_object('name', v_chosen_svc.name, 'price', v_chosen_svc.price, 'category', 'service')),
            v_chosen_svc.price,
            v_pay,
            'appointment'
          );
        END LOOP;
      END IF;
      v_d := v_d + 1;
    END LOOP;

    -- Historical cancelled appointment for Radar "Histórico de cancelamentos"
    INSERT INTO public.appointments (
      barber_id, client_id, appointment_date, start_time, end_time,
      total_duration_minutes, total_price, for_other, status, cancel_reason, cancelled_at
    ) VALUES (
      v_barber.id,
      v_client_ids[((v_barber_idx * 3 + 2) % 30) + 1],
      GREATEST(v_curr_month_start, v_today - 3),
      '15:00'::time,
      '15:50'::time,
      50,
      v_svc_combo.price,
      false,
      'cancelled_by_client',
      'Surgiu reunião no trabalho',
      now() - interval '3 days'
    ) RETURNING id INTO v_appt_id;

    INSERT INTO public.appointment_services (appointment_id, service_id, service_name, price, duration_minutes)
    VALUES (v_appt_id, v_svc_combo.id, v_svc_combo.name, v_svc_combo.price, v_svc_combo.duration_minutes);

    -- Current Month Expenses
    INSERT INTO public.barber_expenses (barber_id, expense_date, description, category, amount)
    VALUES
      (v_barber.id, v_curr_month_start + 2, 'Lâminas premium, shaver foil e higienizador Clipper', 'insumos', 95.00),
      (v_barber.id, LEAST(v_today, v_curr_month_start + 8), 'Estoque pomada efeito matte e óleo para barba', 'produtos', 80.00);

    -- 2.C Today's Completed Appointments & Walk-in Sales (so "Vendas do Dia" opens vibrant & populated!)
    -- Today Completed #1 (09:30 - Corte + Barba via Pix)
    v_c_id := v_client_ids[((v_barber_idx * 2) % 30) + 1];
    INSERT INTO public.appointments (
      barber_id, client_id, appointment_date, start_time, end_time,
      total_duration_minutes, total_price, for_other, status, completed_at
    ) VALUES (
      v_barber.id, v_c_id, v_today, '09:30'::time, '10:20'::time,
      50, v_svc_combo.price, false, 'completed', now() - interval '5 hours'
    ) RETURNING id INTO v_appt_id;

    INSERT INTO public.appointment_services (appointment_id, service_id, service_name, price, duration_minutes)
    VALUES (v_appt_id, v_svc_combo.id, v_svc_combo.name, v_svc_combo.price, v_svc_combo.duration_minutes);

    INSERT INTO public.sales (
      barber_id, appointment_id, client_id, client_name,
      sale_date, sale_time, items_summary, items_json, amount, payment_method, sale_type
    ) VALUES (
      v_barber.id, v_appt_id, v_c_id, v_client_names[((v_barber_idx * 2) % 30) + 1],
      v_today, '10:20'::time, v_svc_combo.name,
      jsonb_build_array(jsonb_build_object('name', v_svc_combo.name, 'price', v_svc_combo.price, 'category', 'service')),
      v_svc_combo.price, 'pix', 'appointment'
    );

    -- Today Completed #2 (11:00 - Reflexo Alinhado via Cartão)
    v_c_id := v_client_ids[((v_barber_idx * 2 + 7) % 30) + 1];
    INSERT INTO public.appointments (
      barber_id, client_id, appointment_date, start_time, end_time,
      total_duration_minutes, total_price, for_other, status, completed_at
    ) VALUES (
      v_barber.id, v_c_id, v_today, '11:00'::time, '12:00'::time,
      60, v_svc_reflexo.price, false, 'completed', now() - interval '3 hours'
    ) RETURNING id INTO v_appt_id;

    INSERT INTO public.appointment_services (appointment_id, service_id, service_name, price, duration_minutes)
    VALUES (v_appt_id, v_svc_reflexo.id, v_svc_reflexo.name, v_svc_reflexo.price, v_svc_reflexo.duration_minutes);

    INSERT INTO public.sales (
      barber_id, appointment_id, client_id, client_name,
      sale_date, sale_time, items_summary, items_json, amount, payment_method, sale_type
    ) VALUES (
      v_barber.id, v_appt_id, v_c_id, v_client_names[((v_barber_idx * 2 + 7) % 30) + 1],
      v_today, '12:00'::time, v_svc_reflexo.name,
      jsonb_build_array(jsonb_build_object('name', v_svc_reflexo.name, 'price', v_svc_reflexo.price, 'category', 'service')),
      v_svc_reflexo.price, 'card', 'appointment'
    );

    -- Today Completed #3 (14:00 - Corte Degradê + Sobrancelha via Dinheiro)
    v_c_id := v_client_ids[((v_barber_idx * 2 + 13) % 30) + 1];
    INSERT INTO public.appointments (
      barber_id, client_id, appointment_date, start_time, end_time,
      total_duration_minutes, total_price, for_other, status, completed_at
    ) VALUES (
      v_barber.id, v_c_id, v_today, '14:00'::time, '14:40'::time,
      40, v_svc_degrade.price + v_svc_sobrancelha.price, false, 'completed', now() - interval '1 hour'
    ) RETURNING id INTO v_appt_id;

    INSERT INTO public.appointment_services (appointment_id, service_id, service_name, price, duration_minutes)
    VALUES
      (v_appt_id, v_svc_degrade.id, v_svc_degrade.name, v_svc_degrade.price, v_svc_degrade.duration_minutes),
      (v_appt_id, v_svc_sobrancelha.id, v_svc_sobrancelha.name, v_svc_sobrancelha.price, v_svc_sobrancelha.duration_minutes);

    INSERT INTO public.sales (
      barber_id, appointment_id, client_id, client_name,
      sale_date, sale_time, items_summary, items_json, amount, payment_method, sale_type
    ) VALUES (
      v_barber.id, v_appt_id, v_c_id, v_client_names[((v_barber_idx * 2 + 13) % 30) + 1],
      v_today, '14:40'::time, v_svc_degrade.name || ' + ' || v_svc_sobrancelha.name,
      jsonb_build_array(
        jsonb_build_object('name', v_svc_degrade.name, 'price', v_svc_degrade.price, 'category', 'service'),
        jsonb_build_object('name', v_svc_sobrancelha.name, 'price', v_svc_sobrancelha.price, 'category', 'service')
      ),
      v_svc_degrade.price + v_svc_sobrancelha.price, 'cash', 'appointment'
    );

    -- Today Walk-in / Product Sale (#4 - Encaixe / Pomada Modeladora)
    INSERT INTO public.sales (
      barber_id, appointment_id, client_id, client_name,
      sale_date, sale_time, items_summary, items_json, amount, payment_method, sale_type
    ) VALUES (
      v_barber.id, NULL, NULL, 'Cliente Avulso (Encaixe)',
      v_today, '15:15'::time, 'Corte Degradê / Social + Pomada Matte',
      jsonb_build_array(
        jsonb_build_object('name', 'Corte Degradê / Social', 'price', 35.00, 'category', 'service'),
        jsonb_build_object('name', 'Pomada Modeladora Matte', 'price', 25.00, 'category', 'product')
      ),
      60.00, 'pix', 'walk_in'
    );

    -- 2.D Upcoming Confirmed Appointments (Distinct client slot per barber so anti-duplicity is respected!)
    -- Slot A: Next Open Day 1 at 10:00 (Self appointment for dedicated client index)
    -- Note: For Barber 1 (Davi Corga), client #1 is Lucas Almeida (21) 99888-1122!
    v_c_id := v_client_ids[(v_barber_idx - 1) * 4 + 1];
    INSERT INTO public.appointments (
      barber_id, client_id, appointment_date, start_time, end_time,
      total_duration_minutes, total_price, for_other, status
    ) VALUES (
      v_barber.id, v_c_id, v_next_open_1, '10:00'::time, '10:50'::time,
      50, v_svc_combo.price, false, 'confirmed'
    ) RETURNING id INTO v_appt_id;

    INSERT INTO public.appointment_services (appointment_id, service_id, service_name, price, duration_minutes)
    VALUES (v_appt_id, v_svc_combo.id, v_svc_combo.name, v_svc_combo.price, v_svc_combo.duration_minutes);

    -- Slot B: Same client ALSO booked for his son/brother (`for_other = true`!) -> triggers "2 agendamentos ativos" badge in Radar & Agenda!
    INSERT INTO public.appointments (
      barber_id, client_id, appointment_date, start_time, end_time,
      total_duration_minutes, total_price, for_other, beneficiary_name, beneficiary_relation, status
    ) VALUES (
      v_barber.id, v_c_id, v_next_open_1, '11:00'::time, '11:30'::time,
      30, v_svc_infantil.price, true,
      CASE v_barber_idx
        WHEN 1 THEN 'Miguel Almeida'
        WHEN 2 THEN 'Arthur Costa'
        WHEN 3 THEN 'Davi Lucca'
        WHEN 4 THEN 'Bernardo Gomes'
        WHEN 5 THEN 'Heitor Rocha'
        ELSE 'Enzo Gabriel'
      END,
      'Filho',
      'confirmed'
    ) RETURNING id INTO v_appt_id;

    INSERT INTO public.appointment_services (appointment_id, service_id, service_name, price, duration_minutes)
    VALUES (v_appt_id, v_svc_infantil.id, v_svc_infantil.name, v_svc_infantil.price, v_svc_infantil.duration_minutes);

    -- Slot C: Next Open Day 2 at 14:30 (Confirmed self appointment for another client)
    v_c_id := v_client_ids[(v_barber_idx - 1) * 4 + 3];
    INSERT INTO public.appointments (
      barber_id, client_id, appointment_date, start_time, end_time,
      total_duration_minutes, total_price, for_other, status
    ) VALUES (
      v_barber.id, v_c_id, v_next_open_2, '14:30'::time, '15:10'::time,
      40, v_svc_degrade.price + v_svc_sobrancelha.price, false, 'confirmed'
    ) RETURNING id INTO v_appt_id;

    INSERT INTO public.appointment_services (appointment_id, service_id, service_name, price, duration_minutes)
    VALUES
      (v_appt_id, v_svc_degrade.id, v_svc_degrade.name, v_svc_degrade.price, v_svc_degrade.duration_minutes),
      (v_appt_id, v_svc_sobrancelha.id, v_svc_sobrancelha.name, v_svc_sobrancelha.price, v_svc_sobrancelha.duration_minutes);

    -- Slot D: If today is not Sunday/Monday and before 19:30, also add a 19:30 evening slot today so "Minha Agenda (Hoje)" shows an upcoming appointment ready to complete!
    IF EXTRACT(DOW FROM v_today)::int NOT IN (0, 1) THEN
      v_c_id := v_client_ids[(v_barber_idx - 1) * 4 + 4];
      INSERT INTO public.appointments (
        barber_id, client_id, appointment_date, start_time, end_time,
        total_duration_minutes, total_price, for_other, status
      ) VALUES (
        v_barber.id, v_c_id, v_today, '19:30'::time, '20:00'::time,
        30, v_svc_degrade.price, false, 'confirmed'
      ) RETURNING id INTO v_appt_id;

      INSERT INTO public.appointment_services (appointment_id, service_id, service_name, price, duration_minutes)
      VALUES (v_appt_id, v_svc_degrade.id, v_svc_degrade.name, v_svc_degrade.price, v_svc_degrade.duration_minutes);
    END IF;

    -- Lunch break block on Next Open Day 2
    INSERT INTO public.blocked_slots (barber_id, blocked_date, start_time, end_time, is_full_day, reason)
    VALUES (v_barber.id, v_next_open_2, '12:30'::time, '13:30'::time, false, 'Horário de Almoço');

    -- For Barber 1 (Davi Corga): Seed pending Reschedule Proposal for client #2 Matheus Ribeiro (21) 99777-3344!
    IF v_barber_idx = 1 THEN
      INSERT INTO public.appointments (
        barber_id, client_id, appointment_date, start_time, end_time,
        total_duration_minutes, total_price, for_other, status,
        cancel_reason, cancelled_at,
        suggested_date, suggested_start_time, suggested_end_time
      ) VALUES (
        v_barber.id,
        v_client_ids[2], -- Matheus Ribeiro (21) 99777-3344
        v_today,
        '16:00'::time,
        '16:50'::time,
        50,
        v_svc_combo.price,
        false,
        'reschedule_suggested',
        'Atraso no procedimento de platinado anterior — separei um horário especial pra você!',
        now() - interval '30 minutes',
        v_next_open_2,
        '16:00'::time,
        '16:50'::time
      ) RETURNING id INTO v_appt_id;

      INSERT INTO public.appointment_services (appointment_id, service_id, service_name, price, duration_minutes)
      VALUES (v_appt_id, v_svc_combo.id, v_svc_combo.name, v_svc_combo.price, v_svc_combo.duration_minutes);
    END IF;

  END LOOP;
END;
$$;
