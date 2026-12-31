import {
  sanitizeInstagramHandle,
  stripPhoneDigits
} from '../lib/formatters';
import {
  clearAllRealtimeChannels,
  notifyClientAppointmentsSync,
  supabase
} from '../lib/supabase';
import {
  Appointment,
  Barber,
  BarberAvailabilityOverview,
  BarberExpense,
  BarberFinancialSettings,
  BlockedSlot,
  BusySlot,
  ClientRadarItem,
  ClientSession,
  DuplicateAppointmentInfo,
  ExpenseCategory,
  PaymentMethod,
  PublicBarber,
  Sale,
  SaleLineJson,
  SaleType,
  ServiceItem
} from '../types/domain';

const DEVICE_TOKENS_KEY = 'iris-barber-device-tokens';

function getStoredDeviceToken(phone: string): string | null {
  try {
    const digits = stripPhoneDigits(phone);
    if (!digits) return null;
    const map = JSON.parse(localStorage.getItem(DEVICE_TOKENS_KEY) || '{}') as Record<
      string,
      string
    >;
    return map[digits] || null;
  } catch {
    return null;
  }
}

function saveStoredDeviceToken(phone: string, token: string): void {
  try {
    const digits = stripPhoneDigits(phone);
    if (!digits || !token) return;
    const map = JSON.parse(localStorage.getItem(DEVICE_TOKENS_KEY) || '{}') as Record<
      string,
      string
    >;
    map[digits] = token;
    localStorage.setItem(DEVICE_TOKENS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota issues
  }
}

// ============================================================================
// Friendly Portuguese Database & Network Error Translator (M4 + M3)
// ============================================================================
export function toFriendlyError(err: unknown, fallback = 'Ocorreu um erro inesperado.'): Error {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return new Error('Sem conexão com a internet. Verifique seu 4G ou Wi-Fi e tente novamente.');
  }

  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
        ? String((err as { message: unknown }).message)
        : String(err ?? '');

  const lower = raw.toLowerCase();

  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('load failed') ||
    lower.includes('network request failed') ||
    lower.includes('fetch')
  ) {
    return new Error(
      'Conexão instável ou sem internet. Verifique seu sinal e tente novamente.'
    );
  }
  if (lower.includes('jwt expired') || lower.includes('invalid jwt')) {
    return new Error('Sua sessão expirou. Faça login novamente para continuar.');
  }
  if (lower.includes('chk_blocked_slots_time_order')) {
    return new Error('O horário de término deve ser maior que o horário de início.');
  }
  if (lower.includes('excl_appointments_no_barber_overlap')) {
    return new Error('Este horário acabou de ser ocupado. Escolha outro horário livre.');
  }
  if (lower.includes('sales_amount_check')) {
    return new Error('O valor da venda deve ser maior que R$ 0,00 e no máximo R$ 20.000,00.');
  }
  if (lower.includes('barber_expenses_amount_check')) {
    return new Error('O valor da despesa deve ser maior que R$ 0,00 e no máximo R$ 20.000,00.');
  }
  if (lower.includes('services_price_check')) {
    return new Error('O valor do serviço deve estar entre R$ 0,00 e R$ 5.000,00.');
  }
  if (lower.includes('barber_financial_settings_monthly_goal_check')) {
    return new Error('A meta mensal deve estar entre R$ 0,00 e R$ 500.000,00.');
  }
  if (lower.includes('permission denied') || lower.includes('row-level security')) {
    return new Error('Permissão negada para realizar esta operação.');
  }

  return new Error(raw || fallback);
}

// ============================================================================
// Normalization helpers (Postgres numeric -> JS number)
// ============================================================================
function mapService(row: Record<string, unknown>): ServiceItem {
  return {
    id: String(row.id),
    barber_id: String(row.barber_id),
    name: String(row.name ?? ''),
    description: String(row.description ?? ''),
    price: Number(row.price ?? 0),
    duration_minutes: Number(row.duration_minutes ?? 30),
    is_active: Boolean(row.is_active ?? true),
    sort_order: Number(row.sort_order ?? 0)
  };
}

function mapSale(row: Record<string, unknown>): Sale {
  const rawItems = Array.isArray(row.items_json) ? row.items_json : [];
  return {
    id: String(row.id),
    barber_id: String(row.barber_id),
    appointment_id: row.appointment_id ? String(row.appointment_id) : null,
    client_id: row.client_id ? String(row.client_id) : null,
    client_name: String(row.client_name ?? 'Cliente Avulso'),
    sale_date: String(row.sale_date),
    sale_time: String(row.sale_time ?? '00:00').slice(0, 5),
    items_summary: String(row.items_summary ?? ''),
    items_json: rawItems.map((it: Record<string, unknown>) => ({
      name: String(it.name ?? ''),
      price: Number(it.price ?? 0),
      category: it.category === 'product' ? 'product' : 'service'
    })),
    amount: Number(row.amount ?? 0),
    payment_method: (row.payment_method as PaymentMethod) || 'pix',
    sale_type: (row.sale_type as SaleType) || 'appointment',
    notes: row.notes ? String(row.notes) : null,
    created_at: String(row.created_at ?? '')
  };
}

function mapAppointment(row: Record<string, unknown>): Appointment {
  const rawServices = Array.isArray(row.services)
    ? row.services
    : Array.isArray(row.appointment_services)
      ? row.appointment_services
      : [];

  const barberObj = row.barber as Record<string, unknown> | undefined;
  const clientObj = row.client as Record<string, unknown> | undefined;

  return {
    id: String(row.id),
    barber_id: String(row.barber_id),
    client_id: String(row.client_id),
    appointment_date: String(row.appointment_date),
    start_time: String(row.start_time ?? '').slice(0, 5),
    end_time: String(row.end_time ?? '').slice(0, 5),
    total_duration_minutes: Number(row.total_duration_minutes ?? 30),
    total_price: Number(row.total_price ?? 0),
    for_other: Boolean(row.for_other),
    beneficiary_name: row.beneficiary_name ? String(row.beneficiary_name) : null,
    beneficiary_relation: row.beneficiary_relation ? String(row.beneficiary_relation) : null,
    status: row.status as Appointment['status'],
    cancel_reason: row.cancel_reason ? String(row.cancel_reason) : null,
    cancelled_at: row.cancelled_at ? String(row.cancelled_at) : null,
    suggested_date: row.suggested_date ? String(row.suggested_date) : null,
    suggested_start_time: row.suggested_start_time ? String(row.suggested_start_time).slice(0, 5) : null,
    suggested_end_time: row.suggested_end_time ? String(row.suggested_end_time).slice(0, 5) : null,
    reschedule_accepted:
      row.reschedule_accepted === null || row.reschedule_accepted === undefined
        ? null
        : Boolean(row.reschedule_accepted),
    notes: row.notes ? String(row.notes) : null,
    completed_at: row.completed_at ? String(row.completed_at) : null,
    created_at: String(row.created_at ?? ''),
    barber: barberObj
      ? {
          id: String(barberObj.id),
          name: String(barberObj.name ?? ''),
          instagram: String(barberObj.instagram ?? ''),
          avatar_url: String(barberObj.avatar_url ?? ''),
          specialty: barberObj.specialty ? String(barberObj.specialty) : undefined
        }
      : undefined,
    client: clientObj
      ? {
          id: String(clientObj.id),
          name: String(clientObj.name ?? ''),
          phone: String(clientObj.phone ?? ''),
          phone_digits: String(clientObj.phone_digits ?? '')
        }
      : undefined,
    services: rawServices.map((s: Record<string, unknown>) => ({
      id: String(s.id),
      service_id: s.service_id ? String(s.service_id) : null,
      service_name: String(s.service_name ?? ''),
      price: Number(s.price ?? 0),
      duration_minutes: Number(s.duration_minutes ?? 30)
    }))
  };
}

// ============================================================================
// 1. Public Catalog & Availability (via privacy-safe barbers_public view)
// ============================================================================
export async function fetchActiveBarbers(): Promise<PublicBarber[]> {
  try {
    const { data, error } = await supabase
      .from('barbers_public')
      .select('id, name, instagram, avatar_url, bio, specialty, is_active, display_order')
      .eq('is_active', true)
      .order('display_order', { ascending: true });

    if (error) throw error;
    return (data ?? []) as PublicBarber[];
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao carregar a equipe de barbeiros.');
  }
}

export async function fetchBarberServices(
  barberId: string,
  includeInactive = false
): Promise<ServiceItem[]> {
  try {
    let query = supabase
      .from('services')
      .select('*')
      .eq('barber_id', barberId)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });

    if (!includeInactive) {
      query = query.eq('is_active', true);
    }

    const { data, error } = await query;
    if (error) throw error;
    return (data ?? []).map((r) => mapService(r as Record<string, unknown>));
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao carregar tabela de serviços.');
  }
}

export async function fetchBarbersAvailabilityOverview(
  dateStr: string
): Promise<Record<string, BarberAvailabilityOverview>> {
  try {
    const { data, error } = await supabase.rpc('get_barbers_availability_overview', {
      p_date: dateStr
    });
    if (error) throw error;

    const list = Array.isArray(data) ? data : [];
    const map: Record<string, BarberAvailabilityOverview> = {};
    for (const item of list) {
      map[item.barber_id] = {
        barber_id: String(item.barber_id),
        is_closed: Boolean(item.is_closed),
        is_full_day_blocked: Boolean(item.is_full_day_blocked),
        busy_count: Number(item.busy_count ?? 0),
        min_price: Number(item.min_price ?? 35)
      };
    }
    return map;
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao consultar disponibilidade.');
  }
}

export async function fetchBarberBusySlots(barberId: string, dateStr: string): Promise<BusySlot[]> {
  try {
    const { data, error } = await supabase.rpc('get_barber_busy_slots', {
      p_barber_id: barberId,
      p_date: dateStr
    });
    if (error) throw error;
    return (Array.isArray(data) ? data : []) as BusySlot[];
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao consultar horários ocupados.');
  }
}

// ============================================================================
// 2. Client Identification (Invisible Device Token), Booking & History
// ============================================================================
export async function lookupClientByPhone(phone: string): Promise<{ exists: boolean }> {
  try {
    const { data, error } = await supabase.rpc('lookup_client_by_phone', {
      p_phone: phone
    });
    if (error) throw error;
    const res = data as { exists?: boolean };
    return { exists: Boolean(res?.exists) };
  } catch {
    return { exists: false };
  }
}

export async function identifyClient(
  name: string,
  phone: string,
  options?: { isDemoShortcut?: boolean }
): Promise<ClientSession> {
  try {
    const existingToken = getStoredDeviceToken(phone);
    const { data, error } = await supabase.rpc('identify_client', {
      p_name: name,
      p_phone: phone,
      p_session_token: existingToken,
      p_is_demo_shortcut: Boolean(options?.isDemoShortcut)
    });
    if (error) throw error;

    const session = data as ClientSession;
    if (session?.session_token) {
      saveStoredDeviceToken(session.phone, session.session_token);
    }
    return session;
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao identificar cliente.');
  }
}

export async function fetchClientAppointments(
  clientId: string,
  phone: string,
  sessionToken: string
): Promise<Appointment[]> {
  try {
    const { data, error } = await supabase.rpc('get_client_appointments', {
      p_client_id: clientId,
      p_phone: phone,
      p_session_token: sessionToken
    });
    if (error) throw error;
    const arr = Array.isArray(data) ? data : [];
    return arr.map((row) => mapAppointment(row as Record<string, unknown>));
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao carregar seus agendamentos.');
  }
}

export type CreateAppointmentResult =
  | { ok: true; appointment: Appointment }
  | {
      ok: false;
      code: 'DUPLICATE_SELF_APPOINTMENT';
      message: string;
      existing_appointment: DuplicateAppointmentInfo;
    }
  | {
      ok: false;
      code: string;
      message: string;
    };

export async function createClientAppointment(params: {
  clientId: string;
  phone: string;
  sessionToken: string;
  barberId: string;
  serviceIds: string[];
  date: string;
  startTime: string;
  forOther: boolean;
  beneficiaryName?: string;
  beneficiaryRelation?: string;
  notes?: string;
}): Promise<CreateAppointmentResult> {
  try {
    const { data, error } = await supabase.rpc('create_client_appointment', {
      p_client_id: params.clientId,
      p_phone: params.phone,
      p_session_token: params.sessionToken,
      p_barber_id: params.barberId,
      p_service_ids: params.serviceIds,
      p_date: params.date,
      p_start_time: params.startTime,
      p_for_other: params.forOther,
      p_beneficiary_name: params.beneficiaryName ?? null,
      p_beneficiary_relation: params.beneficiaryRelation ?? null,
      p_notes: params.notes ?? null
    });

    if (error) {
      if (error.message.includes('DUPLICATE_SELF_APPOINTMENT')) {
        return {
          ok: false,
          code: 'DUPLICATE_SELF_APPOINTMENT_DB',
          message: 'Você já possui um agendamento ativo confirmado para você mesmo.'
        };
      }
      throw error;
    }

    const res = data as Record<string, unknown>;
    if (res.ok) {
      notifyClientAppointmentsSync();
      return {
        ok: true,
        appointment: mapAppointment(res.appointment as Record<string, unknown>)
      };
    }

    if (res.code === 'DUPLICATE_SELF_APPOINTMENT' && res.existing_appointment) {
      const ex = res.existing_appointment as Record<string, unknown>;
      return {
        ok: false,
        code: 'DUPLICATE_SELF_APPOINTMENT',
        message: String(res.message ?? ''),
        existing_appointment: {
          id: String(ex.id),
          appointment_date: String(ex.appointment_date),
          start_time: String(ex.start_time ?? '').slice(0, 5),
          end_time: String(ex.end_time ?? '').slice(0, 5),
          total_price: Number(ex.total_price ?? 0),
          barber_name: String(ex.barber_name ?? ''),
          barber_instagram: String(ex.barber_instagram ?? ''),
          services_summary: String(ex.services_summary ?? '')
        }
      };
    }

    return {
      ok: false,
      code: String(res.code ?? 'ERROR'),
      message: String(res.message ?? 'Não foi possível concluir o agendamento.')
    };
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao confirmar agendamento.');
  }
}

export async function cancelClientAppointment(
  clientId: string,
  phone: string,
  sessionToken: string,
  appointmentId: string,
  reason?: string
): Promise<void> {
  try {
    const { data, error } = await supabase.rpc('client_cancel_appointment', {
      p_client_id: clientId,
      p_phone: phone,
      p_session_token: sessionToken,
      p_appointment_id: appointmentId,
      p_reason: reason ?? null
    });
    if (error) throw error;
    const res = data as { ok: boolean; message?: string };
    if (!res.ok) throw new Error(res.message || 'Erro ao cancelar agendamento.');
    notifyClientAppointmentsSync();
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao cancelar agendamento.');
  }
}

export async function respondToRescheduleProposal(
  clientId: string,
  phone: string,
  sessionToken: string,
  appointmentId: string,
  accept: boolean
): Promise<void> {
  try {
    const { data, error } = await supabase.rpc('client_respond_reschedule', {
      p_client_id: clientId,
      p_phone: phone,
      p_session_token: sessionToken,
      p_appointment_id: appointmentId,
      p_accept: accept
    });
    if (error) throw error;
    const res = data as { ok: boolean; message?: string };
    if (!res.ok) throw new Error(res.message || 'Não foi possível processar a resposta.');
    notifyClientAppointmentsSync();
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao responder proposta de remarcação.');
  }
}

// ============================================================================
// 3. Barber Authentication & Strictly Isolated Portal (RLS Enforced)
// ============================================================================
export function resolveBarberIdentifierToEmail(identifier: string): string {
  const clean = identifier.trim().toLowerCase();
  if (clean.includes('@') && !clean.startsWith('@')) {
    return clean;
  }
  const handle = clean.replace(/^@/, '');
  return `${handle}@irisbarber.com`;
}

export async function signInBarber(identifier: string, password: string): Promise<Barber> {
  try {
    const email = resolveBarberIdentifierToEmail(identifier);
    const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
      email,
      password
    });

    if (authError || !authData.user) {
      throw new Error('Credenciais inválidas. Verifique seu e-mail/@usuário e senha.');
    }

    const { data: barber, error: barberError } = await supabase
      .from('barbers')
      .select('*')
      .eq('user_id', authData.user.id)
      .single();

    if (barberError || !barber) {
      await supabase.auth.signOut();
      throw new Error('Perfil de barbeiro não encontrado para esta conta.');
    }

    return barber as Barber;
  } catch (err) {
    throw toFriendlyError(err, 'Falha na autenticação.');
  }
}

export async function signOutBarber(): Promise<void> {
  clearAllRealtimeChannels();
  await supabase.auth.signOut();
}

// A3: Verify authentic live session via supabase.auth.getUser() (not local cache alone)
export async function fetchCurrentAuthenticatedBarber(): Promise<Barber | null> {
  try {
    const {
      data: { user },
      error: userError
    } = await supabase.auth.getUser();

    if (userError || !user) return null;

    const { data: barber, error } = await supabase
      .from('barbers')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle();

    if (error || !barber) return null;
    return barber as Barber;
  } catch {
    return null;
  }
}

export async function updateBarberProfile(
  barberId: string,
  updates: Partial<Pick<Barber, 'name' | 'instagram' | 'bio' | 'specialty' | 'avatar_url'>>
): Promise<Barber> {
  try {
    const formattedInsta =
      updates.instagram !== undefined
        ? sanitizeInstagramHandle(updates.instagram)
        : undefined;

    const payload = {
      ...updates,
      ...(formattedInsta !== undefined ? { instagram: formattedInsta } : {})
    };

    const { data, error } = await supabase
      .from('barbers')
      .update(payload)
      .eq('id', barberId)
      .select('*')
      .single();

    if (error) throw error;
    return data as Barber;
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao atualizar perfil.');
  }
}

const ALLOWED_AVATAR_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

// A1: Safe raster-only upload + fixed path overwrite + old-file cleanup
export async function uploadBarberAvatarFile(
  userId: string,
  barberId: string,
  file: File
): Promise<string> {
  try {
    if (!ALLOWED_AVATAR_MIMES.has(file.type)) {
      throw new Error('Formato não permitido. Envie apenas imagens JPG, PNG, WebP ou GIF.');
    }
    if (file.size > 5 * 1024 * 1024) {
      throw new Error('A imagem deve ter no máximo 5 MB.');
    }

    const mimeToExt: Record<string, string> = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
      'image/gif': 'gif'
    };
    const safeExt = mimeToExt[file.type] || 'png';
    const targetName = `avatar.${safeExt}`;
    const path = `${userId}/${targetName}`;

    const { error: uploadError } = await supabase.storage
      .from('barber-avatars')
      .upload(path, file, {
        cacheControl: '3600',
        upsert: true,
        contentType: file.type
      });

    if (uploadError) throw uploadError;

    // Clean up any stale files with different names/extensions inside this barber's folder
    const { data: existingFiles } = await supabase.storage.from('barber-avatars').list(userId);
    const stalePaths = (existingFiles ?? [])
      .filter((f) => f.name && f.name !== targetName)
      .map((f) => `${userId}/${f.name}`);
    if (stalePaths.length > 0) {
      await supabase.storage.from('barber-avatars').remove(stalePaths);
    }

    const { data: pubData } = supabase.storage.from('barber-avatars').getPublicUrl(path);
    const cacheBustedUrl = `${pubData.publicUrl}?v=${Date.now()}`;

    await updateBarberProfile(barberId, { avatar_url: cacheBustedUrl });
    return cacheBustedUrl;
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao enviar foto de perfil.');
  }
}

// Financial Settings (RLS isolated)
export async function fetchBarberFinancialSettings(
  barberId: string
): Promise<BarberFinancialSettings> {
  try {
    const { data, error } = await supabase
      .from('barber_financial_settings')
      .select('*')
      .eq('barber_id', barberId)
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      return {
        barber_id: barberId,
        gain_mode: 'autonomous',
        commission_percentage: 100,
        monthly_goal: 6500
      };
    }

    return {
      barber_id: String(data.barber_id),
      gain_mode: data.gain_mode === 'commission' ? 'commission' : 'autonomous',
      commission_percentage: Number(data.commission_percentage ?? 100),
      monthly_goal: Number(data.monthly_goal ?? 6500)
    };
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao carregar configurações financeiras.');
  }
}

export async function upsertBarberFinancialSettings(
  settings: BarberFinancialSettings
): Promise<BarberFinancialSettings> {
  try {
    const { data, error } = await supabase
      .from('barber_financial_settings')
      .upsert({
        barber_id: settings.barber_id,
        gain_mode: settings.gain_mode,
        commission_percentage:
          settings.gain_mode === 'autonomous' ? 100 : settings.commission_percentage,
        monthly_goal: settings.monthly_goal
      })
      .select('*')
      .single();

    if (error) throw error;
    return {
      barber_id: String(data.barber_id),
      gain_mode: data.gain_mode === 'commission' ? 'commission' : 'autonomous',
      commission_percentage: Number(data.commission_percentage ?? 100),
      monthly_goal: Number(data.monthly_goal ?? 6500)
    };
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao salvar configuração financeira.');
  }
}

// Sales (RLS isolated + M3 idempotency_key)
export async function fetchBarberSalesByRange(
  barberId: string,
  startDate: string,
  endDate: string
): Promise<Sale[]> {
  try {
    const { data, error } = await supabase
      .from('sales')
      .select('*')
      .eq('barber_id', barberId)
      .gte('sale_date', startDate)
      .lte('sale_date', endDate)
      .order('sale_date', { ascending: false })
      .order('sale_time', { ascending: false });

    if (error) throw error;
    return (data ?? []).map((r) => mapSale(r as Record<string, unknown>));
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao carregar vendas.');
  }
}

export async function createWalkInSale(params: {
  barberId: string;
  saleDate: string;
  clientName: string;
  itemsSummary: string;
  itemsJson: SaleLineJson[];
  amount: number;
  paymentMethod: PaymentMethod;
  saleType: 'walk_in' | 'product';
  idempotencyKey?: string;
  notes?: string;
}): Promise<Sale> {
  try {
    const nowTime = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'America/Sao_Paulo',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(new Date());

    const rowPayload = {
      barber_id: params.barberId,
      client_name: params.clientName.trim() || 'Cliente Avulso',
      sale_date: params.saleDate,
      sale_time: nowTime,
      items_summary: params.itemsSummary,
      items_json: params.itemsJson,
      amount: params.amount,
      payment_method: params.paymentMethod,
      sale_type: params.saleType,
      idempotency_key: params.idempotencyKey ?? null,
      notes: params.notes?.trim() || null
    };

    const query = params.idempotencyKey
      ? supabase
          .from('sales')
          .upsert(rowPayload, { onConflict: 'idempotency_key' })
          .select('*')
          .single()
      : supabase.from('sales').insert(rowPayload).select('*').single();

    const { data, error } = await query;
    if (error) throw error;
    return mapSale(data as Record<string, unknown>);
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao registrar venda avulsa.');
  }
}

export async function deleteBarberSale(saleId: string): Promise<void> {
  try {
    const { error } = await supabase.from('sales').delete().eq('id', saleId);
    if (error) throw error;
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao excluir lançamento.');
  }
}

// Expenses (RLS isolated)
export async function fetchBarberExpensesByRange(
  barberId: string,
  startDate: string,
  endDate: string
): Promise<BarberExpense[]> {
  try {
    const { data, error } = await supabase
      .from('barber_expenses')
      .select('*')
      .eq('barber_id', barberId)
      .gte('expense_date', startDate)
      .lte('expense_date', endDate)
      .order('expense_date', { ascending: false })
      .order('created_at', { ascending: false });

    if (error) throw error;
    return (data ?? []).map((r) => ({
      id: String(r.id),
      barber_id: String(r.barber_id),
      expense_date: String(r.expense_date),
      description: String(r.description),
      category: r.category as ExpenseCategory,
      amount: Number(r.amount ?? 0),
      created_at: String(r.created_at ?? '')
    }));
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao carregar despesas.');
  }
}

export async function createBarberExpense(params: {
  barberId: string;
  expenseDate: string;
  description: string;
  category: ExpenseCategory;
  amount: number;
}): Promise<BarberExpense> {
  try {
    const { data, error } = await supabase
      .from('barber_expenses')
      .insert({
        barber_id: params.barberId,
        expense_date: params.expenseDate,
        description: params.description.trim(),
        category: params.category,
        amount: params.amount
      })
      .select('*')
      .single();

    if (error) throw error;
    return {
      id: String(data.id),
      barber_id: String(data.barber_id),
      expense_date: String(data.expense_date),
      description: String(data.description),
      category: data.category as ExpenseCategory,
      amount: Number(data.amount ?? 0),
      created_at: String(data.created_at ?? '')
    };
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao salvar despesa.');
  }
}

export async function deleteBarberExpense(expenseId: string): Promise<void> {
  try {
    const { error } = await supabase.from('barber_expenses').delete().eq('id', expenseId);
    if (error) throw error;
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao remover despesa.');
  }
}

// M2: Date-windowed Barber Agenda & Aggregated Clients Radar RPC
export async function fetchBarberAppointmentsByRange(
  barberId: string,
  startDate: string,
  endDate: string
): Promise<Appointment[]> {
  try {
    const { data, error } = await supabase
      .from('appointments')
      .select(
        `
        *,
        client:clients(id, name, phone, phone_digits),
        appointment_services(id, service_id, service_name, price, duration_minutes)
      `
      )
      .eq('barber_id', barberId)
      .gte('appointment_date', startDate)
      .lte('appointment_date', endDate)
      .order('appointment_date', { ascending: true })
      .order('start_time', { ascending: true });

    if (error) throw error;
    return (data ?? []).map((r) => mapAppointment(r as Record<string, unknown>));
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao carregar agendamentos da agenda.');
  }
}

export async function fetchBarberClientsRadar(): Promise<ClientRadarItem[]> {
  try {
    const { data, error } = await supabase.rpc('get_barber_clients_radar');
    if (error) throw error;
    const arr = Array.isArray(data) ? data : [];
    return arr.map((r: Record<string, unknown>) => ({
      client_id: String(r.client_id),
      name: String(r.name ?? 'Cliente'),
      phone: String(r.phone ?? ''),
      active_count: Number(r.active_count ?? 0),
      completed_count: Number(r.completed_count ?? 0),
      cancelled_count: Number(r.cancelled_count ?? 0),
      total_spent: Number(r.total_spent ?? 0),
      recent_records: Array.isArray(r.recent_records)
        ? r.recent_records.map((rec: Record<string, unknown>) => ({
            id: String(rec.id),
            appointment_date: String(rec.appointment_date),
            start_time: String(rec.start_time ?? '').slice(0, 5),
            end_time: String(rec.end_time ?? '').slice(0, 5),
            total_price: Number(rec.total_price ?? 0),
            status: rec.status as Appointment['status'],
            for_other: Boolean(rec.for_other),
            beneficiary_name: rec.beneficiary_name ? String(rec.beneficiary_name) : null,
            beneficiary_relation: rec.beneficiary_relation ? String(rec.beneficiary_relation) : null,
            services_summary: String(rec.services_summary ?? 'Atendimento')
          }))
        : []
    }));
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao carregar radar de clientes.');
  }
}

export async function completeBarberAppointment(
  appointmentId: string,
  paymentMethod: PaymentMethod
): Promise<{ sale_id: string; sale_date: string; amount: number }> {
  try {
    const { data, error } = await supabase.rpc('barber_complete_appointment', {
      p_appointment_id: appointmentId,
      p_payment_method: paymentMethod
    });

    if (error) throw error;
    notifyClientAppointmentsSync();
    return data as { sale_id: string; sale_date: string; amount: number };
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao concluir atendimento.');
  }
}

export async function cancelOrSuggestBarberAppointment(params: {
  appointmentId: string;
  reason: string;
  suggestNew: boolean;
  suggestedDate?: string;
  suggestedStartTime?: string;
}): Promise<void> {
  try {
    const { error } = await supabase.rpc('barber_cancel_or_suggest_appointment', {
      p_appointment_id: params.appointmentId,
      p_reason: params.reason,
      p_suggest_new: params.suggestNew,
      p_suggested_date: params.suggestNew ? params.suggestedDate ?? null : null,
      p_suggested_start_time: params.suggestNew ? params.suggestedStartTime ?? null : null
    });

    if (error) throw error;
    notifyClientAppointmentsSync();
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao cancelar ou sugerir novo horário.');
  }
}

// Blocked Slots (RLS isolated)
export async function fetchBarberBlockedSlots(
  barberId: string,
  dateStr?: string
): Promise<BlockedSlot[]> {
  try {
    let query = supabase
      .from('blocked_slots')
      .select('*')
      .eq('barber_id', barberId)
      .order('blocked_date', { ascending: true })
      .order('start_time', { ascending: true });

    if (dateStr) {
      query = query.eq('blocked_date', dateStr);
    }

    const { data, error } = await query;
    if (error) throw error;
    return (data ?? []).map((r) => ({
      id: String(r.id),
      barber_id: String(r.barber_id),
      blocked_date: String(r.blocked_date),
      start_time: String(r.start_time ?? '').slice(0, 5),
      end_time: String(r.end_time ?? '').slice(0, 5),
      is_full_day: Boolean(r.is_full_day),
      reason: String(r.reason ?? ''),
      created_at: String(r.created_at ?? '')
    }));
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao carregar bloqueios de agenda.');
  }
}

export async function createBarberBlockedSlot(params: {
  barberId: string;
  blockedDate: string;
  startTime: string;
  endTime: string;
  isFullDay: boolean;
  reason: string;
}): Promise<BlockedSlot> {
  try {
    const { data, error } = await supabase
      .from('blocked_slots')
      .insert({
        barber_id: params.barberId,
        blocked_date: params.blockedDate,
        start_time: params.isFullDay ? '09:00' : params.startTime,
        end_time: params.isFullDay ? '21:00' : params.endTime,
        is_full_day: params.isFullDay,
        reason: params.reason.trim() || (params.isFullDay ? 'Folga do dia' : 'Horário bloqueado')
      })
      .select('*')
      .single();

    if (error) throw error;
    return {
      id: String(data.id),
      barber_id: String(data.barber_id),
      blocked_date: String(data.blocked_date),
      start_time: String(data.start_time ?? '').slice(0, 5),
      end_time: String(data.end_time ?? '').slice(0, 5),
      is_full_day: Boolean(data.is_full_day),
      reason: String(data.reason ?? ''),
      created_at: String(data.created_at ?? '')
    };
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao bloquear horário.');
  }
}

export async function deleteBarberBlockedSlot(slotId: string): Promise<void> {
  try {
    const { error } = await supabase.from('blocked_slots').delete().eq('id', slotId);
    if (error) throw error;
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao remover bloqueio.');
  }
}

// Barber Services CRUD (RLS isolated)
export async function createBarberService(params: {
  barberId: string;
  name: string;
  description: string;
  price: number;
  durationMinutes: number;
  sortOrder?: number;
}): Promise<ServiceItem> {
  try {
    const { data, error } = await supabase
      .from('services')
      .insert({
        barber_id: params.barberId,
        name: params.name.trim(),
        description: params.description.trim(),
        price: params.price,
        duration_minutes: params.durationMinutes,
        is_active: true,
        sort_order: params.sortOrder ?? 99
      })
      .select('*')
      .single();

    if (error) throw error;
    return mapService(data as Record<string, unknown>);
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao criar serviço.');
  }
}

export async function updateBarberService(
  serviceId: string,
  updates: Partial<{
    name: string;
    description: string;
    price: number;
    duration_minutes: number;
    is_active: boolean;
    sort_order: number;
  }>
): Promise<ServiceItem> {
  try {
    const { data, error } = await supabase
      .from('services')
      .update(updates)
      .eq('id', serviceId)
      .select('*')
      .single();

    if (error) throw error;
    return mapService(data as Record<string, unknown>);
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao atualizar serviço.');
  }
}

export async function deleteBarberService(serviceId: string): Promise<void> {
  try {
    const { error } = await supabase.from('services').delete().eq('id', serviceId);
    if (error) throw error;
  } catch (err) {
    throw toFriendlyError(err, 'Erro ao excluir serviço.');
  }
}

// ============================================================================
// 4. Scoped Realtime Subscriptions (M1: Zero global broadcast storm / zero idle RLS subs)
// ============================================================================
export function subscribeBarberRealtime(barberId: string, onChange: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const triggerDebounced = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      onChange();
    }, 260);
  };

  const filter = `barber_id=eq.${barberId}`;
  const pgChannel = supabase
    .channel(`iris-barber-${barberId}-${Math.random().toString(36).slice(2, 7)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments', filter }, triggerDebounced)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'sales', filter }, triggerDebounced)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'services', filter }, triggerDebounced)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'blocked_slots', filter }, triggerDebounced)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'barber_expenses', filter }, triggerDebounced)
    .subscribe();

  return () => {
    if (timer) clearTimeout(timer);
    supabase.removeChannel(pgChannel);
  };
}

export function subscribeClientRealtime(onChange: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const triggerDebounced = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      onChange();
    }, 300);
  };

  // Only subscribe anon clients to public catalog tables + lightweight client sync broadcast
  const catalogChannel = supabase
    .channel(`iris-catalog-${Math.random().toString(36).slice(2, 7)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, triggerDebounced)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'barbers' }, triggerDebounced)
    .subscribe();

  const clientBroadcast = supabase
    .channel('iris-client-sync')
    .on('broadcast', { event: 'appointments-changed' }, triggerDebounced)
    .subscribe();

  return () => {
    if (timer) clearTimeout(timer);
    supabase.removeChannel(catalogChannel);
    supabase.removeChannel(clientBroadcast);
  };
}
