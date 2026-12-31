import { BusySlot, PaymentMethod } from '../types/domain';

export const SHOP_INFO = {
  name: 'Iris Barber',
  instagram: '@iris.barbershop',
  instagramUrl: 'https://instagram.com/iris.barbershop',
  slogan: 'Aqui o seu corte se destaca!',
  address: 'Av. Comendador Teles, 1793 — Jardim Íris, São João de Meriti - RJ',
  shortAddress: 'Av. Comendador Teles, 1793 • Jardim Íris, SJM',
  mapsUrl:
    'https://www.google.com/maps/search/?api=1&query=Av.+Comendador+Teles,+1793+-+Jardim+Iris,+Sao+Joao+de+Meriti+-+RJ',
  scheduleText: 'Ter a Sáb: 09h às 21h • Dom: 09h às 13h • Seg: Fechado'
} as const;

export function stripPhoneDigits(raw: string): string {
  const digits = (raw || '').replace(/\D/g, '');
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) {
    return digits.slice(2);
  }
  return digits.slice(0, 11);
}

export function formatPhoneBR(raw: string): string {
  const d = stripPhoneDigits(raw);
  if (d.length === 0) return '';
  if (d.length <= 2) return `(${d}`;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7, 11)}`;
}

export function formatCurrency(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL'
  }).format(Number(value) || 0);
}

export function getTodayISO(): string {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(now);

  const y = parts.find((p) => p.type === 'year')?.value ?? String(now.getFullYear());
  const m = parts.find((p) => p.type === 'month')?.value ?? String(now.getMonth() + 1).padStart(2, '0');
  const d = parts.find((p) => p.type === 'day')?.value ?? String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCurrentTimeMinutesBRT(): number {
  const now = new Date();
  const str = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(now);
  const [hh, mm] = str.split(':').map(Number);
  return (hh || 0) * 60 + (mm || 0);
}

export function parseISODateLocal(isoDate: string): Date {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
}

export function formatDateShortBR(isoDate: string): string {
  if (!isoDate) return '';
  const date = parseISODateLocal(isoDate);
  return new Intl.DateTimeFormat('pt-BR', {
    weekday: 'short',
    day: '2-digit',
    month: 'short'
  })
    .format(date)
    .replace('.', '');
}

export function formatDateFullBR(isoDate: string): string {
  if (!isoDate) return '';
  const date = parseISODateLocal(isoDate);
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }).format(date);
}

export function getShopStatusNow(): { isOpen: boolean; badge: string; detail: string } {
  const todayIso = getTodayISO();
  const date = parseISODateLocal(todayIso);
  const dow = date.getDay(); // 0=Sun, 1=Mon, ... 6=Sat
  const mins = getCurrentTimeMinutesBRT();

  if (dow === 1) {
    return {
      isOpen: false,
      badge: 'Fechado hoje',
      detail: 'Abre Terça às 09:00'
    };
  }

  const openMins = 9 * 60;
  const closeMins = dow === 0 ? 13 * 60 : 21 * 60;

  if (mins >= openMins && mins < closeMins) {
    const closeLabel = dow === 0 ? '13:00' : '21:00';
    return {
      isOpen: true,
      badge: 'Aberto agora',
      detail: `Atendimento hoje até ${closeLabel}`
    };
  }

  if (mins < openMins) {
    return {
      isOpen: false,
      badge: 'Fechado no momento',
      detail: 'Abre hoje às 09:00'
    };
  }

  return {
    isOpen: false,
    badge: 'Expediente encerrado',
    detail: dow === 0 ? 'Abre Terça às 09:00' : dow === 6 ? 'Abre Domingo às 09:00' : 'Abre amanhã às 09:00'
  };
}

export function timeToMinutes(timeStr: string): number {
  const [h, m] = timeStr.slice(0, 5).split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function minutesToTime(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function getNextCalendarDays(count = 16): Array<{
  iso: string;
  weekdayShort: string;
  dayNum: string;
  monthShort: string;
  isMonday: boolean;
  isToday: boolean;
  isSunday: boolean;
}> {
  const todayIso = getTodayISO();
  const base = parseISODateLocal(todayIso);
  const days = [];

  for (let i = 0; i < count; i++) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const iso = `${y}-${m}-${day}`;
    const dow = d.getDay();

    const weekdayShort = new Intl.DateTimeFormat('pt-BR', { weekday: 'short' })
      .format(d)
      .replace('.', '')
      .slice(0, 3);
    const monthShort = new Intl.DateTimeFormat('pt-BR', { month: 'short' })
      .format(d)
      .replace('.', '');

    days.push({
      iso,
      weekdayShort: weekdayShort.charAt(0).toUpperCase() + weekdayShort.slice(1),
      dayNum: day,
      monthShort,
      isMonday: dow === 1,
      isToday: iso === todayIso,
      isSunday: dow === 0
    });
  }

  return days;
}

export function getFirstAvailableBookingDate(): string {
  const days = getNextCalendarDays(7);
  const nowMins = getCurrentTimeMinutesBRT();
  for (const d of days) {
    if (d.isMonday) continue;
    const closeMins = d.isSunday ? 13 * 60 : 21 * 60;
    if (d.isToday && nowMins >= closeMins - 30) continue;
    return d.iso;
  }
  return days.find((d) => !d.isMonday)?.iso ?? getTodayISO();
}

export function generateAvailableTimeSlots(
  isoDate: string,
  durationMinutes: number,
  busySlots: BusySlot[]
): string[] {
  const d = parseISODateLocal(isoDate);
  const dow = d.getDay();
  if (dow === 1) return []; // Closed on Mondays

  const openMins = 9 * 60;
  const closeMins = dow === 0 ? 13 * 60 : 21 * 60;
  const todayIso = getTodayISO();
  const nowMins = getCurrentTimeMinutesBRT();
  const step = 30;
  const dur = Math.max(10, durationMinutes || 30);

  const busyIntervals = busySlots.map((b) => ({
    start: timeToMinutes(b.start_time),
    end: timeToMinutes(b.end_time)
  }));

  const available: string[] = [];
  for (let start = openMins; start + dur <= closeMins; start += step) {
    if (isoDate === todayIso && start <= nowMins + 10) {
      continue;
    }
    const end = start + dur;
    const overlaps = busyIntervals.some((b) => start < b.end && end > b.start);
    if (!overlaps) {
      available.push(minutesToTime(start));
    }
  }

  return available;
}

export function buildWhatsAppLink(phoneOrEmpty: string, text: string): string {
  const digits = stripPhoneDigits(phoneOrEmpty);
  const encoded = encodeURIComponent(text);
  if (digits.length >= 10) {
    return `https://wa.me/55${digits}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}

export function sanitizeInstagramHandle(raw: string): string {
  const cleaned = (raw || '')
    .trim()
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, '')
    .replace(/^@+/, '')
    .split(/[/?#]/)[0]
    .replace(/[^a-zA-Z0-9._]/g, '')
    .slice(0, 30);
  return cleaned ? `@${cleaned}` : '@iris.barbershop';
}

export function buildInstagramUrl(handle: string): string {
  const clean = sanitizeInstagramHandle(handle).replace(/^@/, '');
  return `https://instagram.com/${encodeURIComponent(clean)}`;
}

export function addDaysISO(isoDate: string, deltaDays: number): string {
  const d = parseISODateLocal(isoDate);
  d.setDate(d.getDate() + deltaDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function paymentMethodLabel(method: PaymentMethod): string {
  switch (method) {
    case 'pix':
      return 'Pix';
    case 'cash':
      return 'Dinheiro';
    case 'card':
      return 'Cartão';
  }
}

export function getMonthRangeISO(year: number, monthIndex0: number): {
  startDate: string;
  endDate: string;
  daysInMonth: number;
} {
  const daysInMonth = new Date(year, monthIndex0 + 1, 0).getDate();
  const mm = String(monthIndex0 + 1).padStart(2, '0');
  return {
    startDate: `${year}-${mm}-01`,
    endDate: `${year}-${mm}-${String(daysInMonth).padStart(2, '0')}`,
    daysInMonth
  };
}
