-- ============================================================================
-- Iris Barber — Seed Official 6 Barbers in Supabase Auth, Profiles & Services
-- Default test password for all 6 barbers: Iris@2026
-- ============================================================================

DO $$
DECLARE
  r RECORD;
  v_user_id uuid;
  v_barber_id uuid;
  v_project_url text := 'https://qtjybjmaezgbglyrwrfa.supabase.co';
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      (
        1,
        'Davi Corga',
        '@davizin_dvz',
        'davizin_dvz@irisbarber.com',
        'Fade Navalhado & Visagismo Urbano',
        'Especialista em degradê limpo, acabamento milimétrico na navalha e cortes modernos.',
        'autonomous',
        100.00::numeric,
        7500.00::numeric
      ),
      (
        2,
        'Xandy Barbosa',
        '@xandy_barbosa22',
        'xandy_barbosa22@irisbarber.com',
        'Platinado Global & Reflexo Alinhado',
        'Referência em química capilar masculina, nevou sem ardência e alinhamento de alta precisão.',
        'autonomous',
        100.00::numeric,
        7200.00::numeric
      ),
      (
        3,
        'Fabrício Policarpo',
        '@desenhado_22',
        'desenhado_22@irisbarber.com',
        'Freestyle Artístico & Degradê Mid/High',
        'Traços precisos, freestyle personalizado e cortes urbanos com identidade marcante.',
        'commission',
        70.00::numeric,
        6500.00::numeric
      ),
      (
        4,
        'Filipe Freitas',
        '@filipefreitas_oficial',
        'filipefreitas_oficial@irisbarber.com',
        'Corte Clássico, Social & Barboterapia',
        'Excelência na tesoura, barboterapia na toalha morna e acabamento executivo impecável.',
        'autonomous',
        100.00::numeric,
        6800.00::numeric
      ),
      (
        5,
        'Raphael Nascimento',
        '@raphael.nascimento7',
        'raphael.nascimento7@irisbarber.com',
        'Taper Fade, Afro & Nudred',
        'Domínio em texturas crespas e cacheadas, american taper fade e contorno definido.',
        'commission',
        70.00::numeric,
        6200.00::numeric
      ),
      (
        6,
        'Davi Santos',
        '@russinbarbeiro01',
        'russinbarbeiro01@irisbarber.com',
        'Low Fade, Sobrancelha & Corte Infantil',
        'Atendimento ágil, mão leve para cortes infantis e degradê natural que valoriza o perfil.',
        'autonomous',
        100.00::numeric,
        6400.00::numeric
      )
    ) AS t(ord, name, instagram, email, specialty, bio, gain_mode, comm_pct, goal)
  LOOP
    -- Check if auth user already exists
    SELECT id INTO v_user_id FROM auth.users WHERE email = r.email LIMIT 1;

    IF v_user_id IS NULL THEN
      v_user_id := gen_random_uuid();

      INSERT INTO auth.users (
        instance_id,
        id,
        aud,
        role,
        email,
        encrypted_password,
        email_confirmed_at,
        raw_app_meta_data,
        raw_user_meta_data,
        created_at,
        updated_at,
        confirmation_token,
        recovery_token,
        email_change_token_new,
        email_change,
        email_change_token_current,
        email_change_confirm_status,
        phone_change,
        phone_change_token,
        reauthentication_token,
        is_sso_user,
        is_anonymous
      ) VALUES (
        '00000000-0000-0000-0000-000000000000',
        v_user_id,
        'authenticated',
        'authenticated',
        r.email,
        extensions.crypt('Iris@2026', extensions.gen_salt('bf')),
        now(),
        '{"provider":"email","providers":["email"]}'::jsonb,
        jsonb_build_object(
          'sub', v_user_id::text,
          'name', r.name,
          'instagram', r.instagram,
          'email', r.email,
          'email_verified', true
        ),
        now(),
        now(),
        '',
        '',
        '',
        '',
        '',
        0,
        '',
        '',
        '',
        false,
        false
      );

      INSERT INTO auth.identities (
        id,
        user_id,
        provider_id,
        identity_data,
        provider,
        last_sign_in_at,
        created_at,
        updated_at
      ) VALUES (
        gen_random_uuid(),
        v_user_id,
        v_user_id::text,
        jsonb_build_object(
          'sub', v_user_id::text,
          'email', r.email,
          'email_verified', true,
          'phone_verified', false
        ),
        'email',
        now(),
        now(),
        now()
      );
    END IF;

    -- Upsert Barber public profile
    INSERT INTO public.barbers (
      user_id,
      name,
      instagram,
      email,
      avatar_url,
      bio,
      specialty,
      is_active,
      display_order
    ) VALUES (
      v_user_id,
      r.name,
      r.instagram,
      r.email,
      v_project_url || '/storage/v1/object/public/barber-avatars/' || v_user_id::text || '/avatar.svg',
      r.bio,
      r.specialty,
      true,
      r.ord
    )
    ON CONFLICT (user_id) DO UPDATE SET
      name = EXCLUDED.name,
      instagram = EXCLUDED.instagram,
      specialty = EXCLUDED.specialty,
      bio = EXCLUDED.bio,
      display_order = EXCLUDED.display_order
    RETURNING id INTO v_barber_id;

    -- Upsert Barber private financial settings
    INSERT INTO public.barber_financial_settings (
      barber_id,
      gain_mode,
      commission_percentage,
      monthly_goal
    ) VALUES (
      v_barber_id,
      r.gain_mode,
      r.comm_pct,
      r.goal
    )
    ON CONFLICT (barber_id) DO NOTHING;

    -- Seed official 7 initial editable services if none exist for this barber yet
    IF NOT EXISTS (SELECT 1 FROM public.services WHERE barber_id = v_barber_id) THEN
      INSERT INTO public.services (barber_id, name, description, price, duration_minutes, is_active, sort_order)
      VALUES
        (v_barber_id, 'Corte Degradê / Social', 'Degradê limpo na zero/navalha ou corte social clássico com finalização.', 35.00, 30, true, 1),
        (v_barber_id, 'Corte + Barba', 'Combo completo: corte personalizado + barba alinhada na navalha e pós-barba.', 55.00, 50, true, 2),
        (v_barber_id, 'Barba na Navalha', 'Alinhamento preciso com toalha morna, espuma hidratante e navalha.', 25.00, 20, true, 3),
        (v_barber_id, 'Reflexo Alinhado', 'Luzes masculinas alinhadas com matização sob medida e corte incluso.', 70.00, 60, true, 4),
        (v_barber_id, 'Nevou / Platinado', 'Descoloração global protegida em tom branco gelo/platinado + corte.', 110.00, 90, true, 5),
        (v_barber_id, 'Sobrancelha', 'Design e limpeza rápida na navalha para valorizar a expressão.', 10.00, 10, true, 6),
        (v_barber_id, 'Corte Infantil', 'Corte moderno com atenção especial e paciência para crianças.', 30.00, 30, true, 7);
    END IF;
  END LOOP;
END;
$$;
