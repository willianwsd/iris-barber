import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Ban,
  Banknote,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Loader2,
  MessageCircle,
  QrCode,
  Repeat,
  Trash2,
  Users
} from 'lucide-react';
import { toast } from 'sonner';
import {
  addDaysISO,
  buildWhatsAppLink,
  formatCurrency,
  formatDateFullBR,
  formatDateShortBR,
  generateAvailableTimeSlots,
  getFirstAvailableBookingDate,
  getTodayISO,
  parseISODateLocal,
  paymentMethodLabel,
  SHOP_INFO,
  timeToMinutes
} from '../../lib/formatters';
import {
  cancelOrSuggestBarberAppointment,
  completeBarberAppointment,
  createBarberBlockedSlot,
  deleteBarberBlockedSlot,
  fetchBarberAppointmentsByRange,
  fetchBarberBlockedSlots,
  fetchBarberBusySlots
} from '../../services/api';
import {
  Appointment,
  Barber,
  BlockedSlot,
  BusySlot,
  ClientRadarItem,
  PaymentMethod
} from '../../types/domain';
import { GlassModal } from '../shared/GlassModal';
import { StatusBadge } from '../shared/StatusBadge';

interface BarberAgendaTabProps {
  barber: Barber;
  windowAppointments: Appointment[];
  clientsRadar: ClientRadarItem[];
  loading: boolean;
  onRefreshAll: () => Promise<void>;
}

const CANCEL_REASON_CHIPS = [
  'Imprevisto pessoal',
  'Atraso na agenda',
  'Horário indisponível',
  'Manutenção de equipamento'
];

export const BarberAgendaTab: React.FC<BarberAgendaTabProps> = ({
  barber,
  windowAppointments,
  clientsRadar,
  loading,
  onRefreshAll
}) => {
  const todayIso = getTodayISO();
  const defaultMinDate = useMemo(() => addDaysISO(todayIso, -14), [todayIso]);
  const defaultMaxDate = useMemo(() => addDaysISO(todayIso, 60), [todayIso]);

  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [extraDayAppointments, setExtraDayAppointments] = useState<Appointment[] | null>(null);
  const [loadingExtraDay, setLoadingExtraDay] = useState(false);
  const [blockedSlots, setBlockedSlots] = useState<BlockedSlot[]>([]);
  const [removingBlockId, setRemovingBlockId] = useState<string | null>(null);

  // Complete & Register Sale modal
  const [completingAppt, setCompletingAppt] = useState<Appointment | null>(null);
  const [selectedPayment, setSelectedPayment] = useState<PaymentMethod>('pix');
  const [savingComplete, setSavingComplete] = useState(false);

  // Smart Cancel / Reschedule Suggestion modal
  const [cancellingAppt, setCancellingAppt] = useState<Appointment | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [suggestNewSlot, setSuggestNewSlot] = useState(true);
  const [suggestedDate, setSuggestedDate] = useState<string>(() => getFirstAvailableBookingDate());
  const [suggestedBusySlots, setSuggestedBusySlots] = useState<BusySlot[]>([]);
  const [suggestedTime, setSuggestedTime] = useState<string>('');
  const [savingCancel, setSavingCancel] = useState(false);

  // Post-cancel WhatsApp notification prompt
  const [whatsAppNotifyPayload, setWhatsAppNotifyPayload] = useState<{
    clientName: string;
    phone: string;
    message: string;
  } | null>(null);

  // Block Time / Day Off modal
  const [blockModalOpen, setBlockModalOpen] = useState(false);
  const [blockIsFullDay, setBlockIsFullDay] = useState(false);
  const [blockStart, setBlockStart] = useState('12:00');
  const [blockEnd, setBlockEnd] = useState('13:00');
  const [blockReason, setBlockReason] = useState('Horário de Almoço');
  const [savingBlock, setSavingBlock] = useState(false);

  // Load on-demand date if barber navigates outside the default [-14d, +60d] window
  useEffect(() => {
    const insideWindow = selectedDate >= defaultMinDate && selectedDate <= defaultMaxDate;
    if (insideWindow) {
      setExtraDayAppointments(null);
      return;
    }
    let mounted = true;
    setLoadingExtraDay(true);
    fetchBarberAppointmentsByRange(barber.id, selectedDate, selectedDate)
      .then((res) => {
        if (mounted) setExtraDayAppointments(res);
      })
      .catch((err) => {
        if (mounted) toast.error(err instanceof Error ? err.message : 'Erro ao carregar data.');
      })
      .finally(() => {
        if (mounted) setLoadingExtraDay(false);
      });
    return () => {
      mounted = false;
    };
  }, [barber.id, selectedDate, defaultMinDate, defaultMaxDate]);

  // Load blocked slots for selected date
  useEffect(() => {
    let mounted = true;
    fetchBarberBlockedSlots(barber.id, selectedDate)
      .then((res) => {
        if (mounted) setBlockedSlots(res);
      })
      .catch((err) => {
        if (mounted) toast.error(err instanceof Error ? err.message : 'Erro ao carregar bloqueios.');
      });
    return () => {
      mounted = false;
    };
  }, [barber.id, selectedDate, windowAppointments]);

  // Load busy slots when choosing a suggested reschedule date
  useEffect(() => {
    if (!cancellingAppt || !suggestNewSlot || !suggestedDate) return;
    let mounted = true;
    fetchBarberBusySlots(barber.id, suggestedDate)
      .then((slots) => {
        if (mounted) setSuggestedBusySlots(slots);
      })
      .catch((err) => {
        if (mounted) toast.error(err instanceof Error ? err.message : 'Erro ao consultar horários.');
      });
    return () => {
      mounted = false;
    };
  }, [barber.id, cancellingAppt, suggestNewSlot, suggestedDate]);

  const suggestedAvailableSlots = useMemo(() => {
    if (!cancellingAppt) return [];
    return generateAvailableTimeSlots(
      suggestedDate,
      cancellingAppt.total_duration_minutes,
      suggestedBusySlots
    );
  }, [cancellingAppt, suggestedDate, suggestedBusySlots]);

  // Map server-aggregated client recurrence & active count stats
  const clientStatsMap = useMemo(() => {
    const stats: Record<string, { activeCount: number; completedCount: number }> = {};
    for (const c of clientsRadar) {
      stats[c.client_id] = {
        activeCount: c.active_count,
        completedCount: c.completed_count
      };
    }
    return stats;
  }, [clientsRadar]);

  const dayAppointments = useMemo(() => {
    const source = extraDayAppointments ?? windowAppointments;
    return source
      .filter((a) => a.appointment_date === selectedDate)
      .sort((a, b) => a.start_time.localeCompare(b.start_time));
  }, [extraDayAppointments, windowAppointments, selectedDate]);

  const upcomingDatesSummary = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const a of windowAppointments) {
      if (a.status === 'confirmed' && a.appointment_date >= todayIso) {
        counts[a.appointment_date] = (counts[a.appointment_date] || 0) + 1;
      }
    }
    return Object.entries(counts)
      .sort(([d1], [d2]) => d1.localeCompare(d2))
      .slice(0, 5);
  }, [windowAppointments, todayIso]);

  const shiftDate = (delta: number) => {
    const d = parseISODateLocal(selectedDate);
    d.setDate(d.getDate() + delta);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    setSelectedDate(`${y}-${m}-${day}`);
  };

  const handleConfirmComplete = async () => {
    if (!completingAppt) return;
    setSavingComplete(true);
    try {
      const res = await completeBarberAppointment(completingAppt.id, selectedPayment);
      toast.success(
        `Atendimento concluído! ${formatCurrency(res.amount)} lançado no Caixa Diário e Lucro Mensal.`
      );
      setCompletingAppt(null);
      await onRefreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao concluir atendimento.');
    } finally {
      setSavingComplete(false);
    }
  };

  const handleConfirmSmartCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancellingAppt) return;
    if (cancelReason.trim().length < 3) {
      toast.error('Informe o motivo do cancelamento.');
      return;
    }
    if (suggestNewSlot && (!suggestedDate || !suggestedTime)) {
      toast.error('Escolha a nova data e horário sugeridos para o cliente.');
      return;
    }

    setSavingCancel(true);
    try {
      await cancelOrSuggestBarberAppointment({
        appointmentId: cancellingAppt.id,
        reason: cancelReason.trim(),
        suggestNew: suggestNewSlot,
        suggestedDate: suggestNewSlot ? suggestedDate : undefined,
        suggestedStartTime: suggestNewSlot ? suggestedTime : undefined
      });

      const clientName = cancellingAppt.client?.name || 'Cliente';
      const phone = cancellingAppt.client?.phone || '';
      const servicesList = cancellingAppt.services.map((s) => s.service_name).join(' + ');

      const waMsg = suggestNewSlot
        ? [
            `Fala, *${clientName.split(' ')[0]}*! Tudo bem? Aqui é o *${barber.name}* da *${SHOP_INFO.name}*.`,
            ``,
            `Precisei ajustar seu horário de *${servicesList}* que estava marcado para *${formatDateFullBR(
              cancellingAppt.appointment_date
            )} às ${cancellingAppt.start_time}*.`,
            `📌 *Motivo:* ${cancelReason.trim()}`,
            ``,
            `✨ Já deixei reservado para você uma sugestão de novo horário:`,
            `📅 *${formatDateFullBR(suggestedDate)} às ${suggestedTime}*`,
            ``,
            `Você pode confirmar com 1 toque direto no nosso app ou me responder por aqui!`
          ].join('\n')
        : [
            `Fala, *${clientName.split(' ')[0]}*! Aqui é o *${barber.name}* da *${SHOP_INFO.name}*.`,
            ``,
            `Infelizmente precisei cancelar seu horário de *${servicesList}* em *${formatDateFullBR(
              cancellingAppt.appointment_date
            )} às ${cancellingAppt.start_time}*.`,
            `📌 *Motivo:* ${cancelReason.trim()}`,
            ``,
            `Quando quiser reagendar, estou à disposição!`
          ].join('\n');

      setCancellingAppt(null);
      setCancelReason('');
      setWhatsAppNotifyPayload({ clientName, phone, message: waMsg });
      toast.success(
        suggestNewSlot
          ? 'Proposta de novo horário enviada para o histórico do cliente!'
          : 'Agendamento cancelado com sucesso.'
      );
      await onRefreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao cancelar horário.');
    } finally {
      setSavingCancel(false);
    }
  };

  const handleSaveBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!blockIsFullDay && timeToMinutes(blockEnd) <= timeToMinutes(blockStart)) {
      toast.error('O horário de término deve ser maior que o horário de início.');
      return;
    }
    setSavingBlock(true);
    try {
      await createBarberBlockedSlot({
        barberId: barber.id,
        blockedDate: selectedDate,
        startTime: blockStart,
        endTime: blockEnd,
        isFullDay: blockIsFullDay,
        reason: blockReason
      });
      toast.success(
        blockIsFullDay
          ? 'Dia inteiro bloqueado para folga!'
          : `Faixa ${blockStart}–${blockEnd} bloqueada na agenda.`
      );
      setBlockModalOpen(false);
      const refreshed = await fetchBarberBlockedSlots(barber.id, selectedDate);
      setBlockedSlots(refreshed);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao bloquear horário.');
    } finally {
      setSavingBlock(false);
    }
  };

  const handleRemoveBlock = async (id: string) => {
    if (removingBlockId) return;
    setRemovingBlockId(id);
    try {
      await deleteBarberBlockedSlot(id);
      setBlockedSlots((prev) => prev.filter((b) => b.id !== id));
      toast.success('Bloqueio removido! Horário liberado para clientes.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao desbloquear horário.');
    } finally {
      setRemovingBlockId(null);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-4"
    >
      {/* Header + Block Slot Quick Button */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-xl font-bold uppercase tracking-wide text-zinc-900 dark:text-white">
            Minha Agenda
          </h2>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
            Atendimentos, encaixes e bloqueios de horário
          </p>
        </div>

        <button
          type="button"
          onClick={() => setBlockModalOpen(true)}
          className="btn-glass py-2 px-3 text-xs"
        >
          <Ban className="w-3.5 h-3.5 text-crimson" />
          <span>Bloquear Horário</span>
        </button>
      </div>

      {/* Date Picker Bar */}
      <div className="glass-card rounded-2xl p-2.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => shiftDate(-1)}
            className="w-8 h-8 rounded-xl bg-black/[0.04] dark:bg-white/[0.06] flex items-center justify-center hover:opacity-80 transition"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-crimson" />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
              className="bg-transparent text-xs font-bold text-zinc-900 dark:text-white focus:outline-none cursor-pointer"
            />
            {selectedDate === todayIso ? (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cobalt/15 text-cobalt dark:text-blue-300">
                Hoje
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setSelectedDate(todayIso)}
                className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-crimson/15 text-crimson"
              >
                Hoje
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => shiftDate(1)}
            className="w-8 h-8 rounded-xl bg-black/[0.04] dark:bg-white/[0.06] flex items-center justify-center hover:opacity-80 transition"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Quick jump pills for dates with active confirmed appointments */}
        {upcomingDatesSummary.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1 border-t border-black/[0.06] dark:border-white/[0.08]">
            <span className="text-[10px] font-semibold text-zinc-400 shrink-0">Com horários:</span>
            {upcomingDatesSummary.map(([dt, count]) => (
              <button
                key={dt}
                type="button"
                onClick={() => setSelectedDate(dt)}
                className={`shrink-0 px-2.5 py-1 rounded-xl text-[11px] font-semibold capitalize transition ${
                  selectedDate === dt
                    ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-950'
                    : 'bg-black/[0.04] dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-300'
                }`}
              >
                {dt === todayIso ? 'Hoje' : formatDateShortBR(dt)} ({count})
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Active Blocked Slots on Selected Date */}
      {blockedSlots.length > 0 && (
        <div className="space-y-2">
          {blockedSlots.map((b) => (
            <div
              key={b.id}
              className="glass-card-subtle rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-3 border-crimson/25"
            >
              <div className="flex items-center gap-2.5 text-xs">
                <Ban className="w-4 h-4 text-crimson shrink-0" />
                <div>
                  <span className="font-bold text-zinc-900 dark:text-white">
                    {b.is_full_day ? 'Folga (Dia Inteiro)' : `Bloqueado ${b.start_time} às ${b.end_time}`}
                  </span>
                  <span className="text-zinc-500 dark:text-zinc-400"> • {b.reason}</span>
                </div>
              </div>
              <button
                type="button"
                disabled={removingBlockId === b.id}
                onClick={() => handleRemoveBlock(b.id)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-500 disabled:opacity-50 transition"
                title="Remover bloqueio"
              >
                {removingBlockId === b.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Chronological Appointments List */}
      {loading || loadingExtraDay ? (
        <div className="space-y-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="glass-card rounded-3xl p-5 h-32 animate-pulse" />
          ))}
        </div>
      ) : dayAppointments.length === 0 ? (
        <div className="glass-card rounded-3xl p-8 text-center space-y-2">
          <Clock className="w-8 h-8 text-zinc-400 mx-auto" />
          <p className="text-sm font-bold text-zinc-800 dark:text-zinc-200">
            Nenhum atendimento agendado em {formatDateShortBR(selectedDate)}
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Use as pílulas acima para navegar pelos dias com agendamentos confirmados.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {dayAppointments.map((appt) => {
            const cStats = clientStatsMap[appt.client_id] || {
              activeCount: 0,
              completedCount: 0
            };
            const clientName = appt.client?.name || 'Cliente';
            const clientPhone = appt.client?.phone || '';

            return (
              <div key={appt.id} className="glass-card rounded-3xl p-4 space-y-3">
                {/* Top Row: Time + Status + Value */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-1 rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 font-display text-sm font-bold tabular-nums">
                      {appt.start_time} – {appt.end_time}
                    </span>
                    <StatusBadge status={appt.status} />
                  </div>
                  <span className="font-display text-lg font-bold text-zinc-900 dark:text-white tabular-nums">
                    {formatCurrency(appt.total_price)}
                  </span>
                </div>

                {/* Client Details & Direct WhatsApp */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-zinc-900 dark:text-white">{clientName}</p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                      {clientPhone}
                    </p>

                    {/* Beneficiary Notice when booked for another person */}
                    {appt.for_other && appt.beneficiary_name && (
                      <div className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-cobalt/12 border border-cobalt/25 text-[11px] font-semibold text-blue-700 dark:text-blue-300">
                        <Users className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Agendado por {clientName.split(' ')[0]} para{' '}
                          <strong>{appt.beneficiary_name}</strong>
                          {appt.beneficiary_relation ? ` — ${appt.beneficiary_relation}` : ''}
                        </span>
                      </div>
                    )}

                    {/* Multiple Active Appointments & Recurrence Badges */}
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {cStats.activeCount >= 2 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                          <CalendarClock className="w-3 h-3" />
                          {cStats.activeCount} agendamentos ativos
                        </span>
                      )}
                      {cStats.completedCount >= 2 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald/15 text-emerald-700 dark:text-emerald-300 border border-emerald/25">
                          <Repeat className="w-3 h-3" />
                          Recorrente: {cStats.completedCount}x
                        </span>
                      )}
                    </div>
                  </div>

                  {clientPhone && (
                    <a
                      href={buildWhatsAppLink(
                        clientPhone,
                        `Fala, ${clientName.split(' ')[0]}! Aqui é o ${barber.name} da Iris Barber sobre seu horário das ${appt.start_time}.`
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald/15 text-emerald-700 dark:text-emerald-300 border border-emerald/30 text-xs font-bold hover:bg-emerald/25 transition shrink-0"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>WhatsApp</span>
                    </a>
                  )}
                </div>

                {/* Services summary */}
                <div className="rounded-2xl bg-black/[0.03] dark:bg-white/[0.04] px-3 py-2 text-xs text-zinc-700 dark:text-zinc-200 font-medium">
                  {appt.services.map((s) => s.service_name).join(' + ')} (
                  {appt.total_duration_minutes} min)
                </div>

                {/* Quick Actions for Confirmed Appointments */}
                {appt.status === 'confirmed' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPayment('pix');
                        setCompletingAppt(appt);
                      }}
                      className="btn-emerald py-2.5 text-xs"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Concluir e Registrar Venda</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setCancellingAppt(appt);
                        setCancelReason('Imprevisto pessoal');
                        setSuggestNewSlot(true);
                        setSuggestedDate(getFirstAvailableBookingDate());
                        setSuggestedTime('');
                      }}
                      className="btn-glass py-2.5 text-xs text-rose-600 dark:text-rose-400"
                    >
                      <CalendarClock className="w-4 h-4" />
                      <span>Cancelar / Sugerir Horário</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL A: CONCLUIR ATENDIMENTO & REGISTRAR FORMA DE PAGAMENTO         */}
      {/* ==================================================================== */}
      <GlassModal
        open={Boolean(completingAppt)}
        onClose={() => setCompletingAppt(null)}
        title="Concluir Atendimento"
        bodyClassName="space-y-4"
      >
        {completingAppt && (
          <>
            <div className="rounded-2xl bg-black/[0.04] dark:bg-white/[0.05] p-3.5 text-xs space-y-1">
              <p className="font-bold text-sm text-zinc-900 dark:text-white">
                {completingAppt.client?.name}
              </p>
              <p className="text-zinc-500 dark:text-zinc-400">
                {completingAppt.services.map((s) => s.service_name).join(' + ')}
              </p>
              <p className="font-display text-xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums pt-1">
                {formatCurrency(completingAppt.total_price)}
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold mb-2">
                Selecione a Forma de Pagamento Recebida:
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { key: 'pix', icon: QrCode },
                    { key: 'cash', icon: Banknote },
                    { key: 'card', icon: CreditCard }
                  ] as const
                ).map(({ key, icon: Icon }) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSelectedPayment(key)}
                    className={`py-3 rounded-2xl text-xs font-bold border flex flex-col items-center gap-1.5 transition ${
                      selectedPayment === key
                        ? 'bg-emerald text-white border-emerald shadow-md shadow-emerald/25'
                        : 'bg-black/[0.03] dark:bg-white/[0.05] border-black/10 dark:border-white/10'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{paymentMethodLabel(key)}</span>
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              disabled={savingComplete}
              onClick={handleConfirmComplete}
              className="btn-emerald w-full py-3.5"
            >
              {savingComplete ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Confirmar Venda no Caixa & Lucro Mensal</span>
                </>
              )}
            </button>
          </>
        )}
      </GlassModal>

      {/* ==================================================================== */}
      {/* MODAL B: CANCELAMENTO INTELIGENTE + SUGESTÃO DE NOVO HORÁRIO         */}
      {/* ==================================================================== */}
      <GlassModal
        open={Boolean(cancellingAppt)}
        onClose={() => setCancellingAppt(null)}
        title="Cancelar / Remarcar Cliente"
        onSubmit={handleConfirmSmartCancel}
        bodyClassName="space-y-4"
      >
        {cancellingAppt && (
          <>
            <div>
              <label className="block text-xs font-bold mb-1.5">
                Motivo do Cancelamento (obrigatório) *
              </label>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {CANCEL_REASON_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setCancelReason(chip)}
                    className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold border transition ${
                      cancelReason === chip
                        ? 'bg-crimson text-white border-crimson'
                        : 'bg-black/[0.03] dark:bg-white/[0.05] border-black/10 dark:border-white/10'
                    }`}
                  >
                    {chip}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Descreva o motivo para o cliente..."
                className="glass-input text-xs"
                required
              />
            </div>

            {/* Toggle: Sugerir outro horário */}
            <div className="rounded-2xl bg-black/[0.03] dark:bg-white/[0.04] p-3.5 space-y-3 border border-black/10 dark:border-white/10">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-zinc-900 dark:text-white">
                    Sugerir outro horário para o cliente
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    O cliente poderá aceitar com 1 toque no app
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={suggestNewSlot}
                  onClick={() => setSuggestNewSlot((prev) => !prev)}
                  className={`w-11 h-6 rounded-full p-0.5 transition-colors ${
                    suggestNewSlot ? 'bg-cobalt' : 'bg-zinc-400 dark:bg-zinc-700'
                  }`}
                >
                  <span
                    className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                      suggestNewSlot ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {suggestNewSlot && (
                <div className="space-y-2.5 pt-2 border-t border-black/10 dark:border-white/10">
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Nova Data Livre</label>
                    <input
                      type="date"
                      min={todayIso}
                      value={suggestedDate}
                      onChange={(e) => {
                        setSuggestedDate(e.target.value);
                        setSuggestedTime('');
                      }}
                      className="glass-input text-xs py-2"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold mb-1.5">
                      Novo Horário Livre ({cancellingAppt.total_duration_minutes} min)
                    </label>
                    {suggestedAvailableSlots.length === 0 ? (
                      <p className="text-[11px] text-amber-500">
                        Sem horários livres nesta data (segundas fechado). Escolha outra data.
                      </p>
                    ) : (
                      <div className="grid grid-cols-4 gap-1.5">
                        {suggestedAvailableSlots.map((slot) => (
                          <button
                            key={slot}
                            type="button"
                            onClick={() => setSuggestedTime(slot)}
                            className={`py-1.5 rounded-xl text-xs font-bold tabular-nums border ${
                              suggestedTime === slot
                                ? 'bg-cobalt text-white border-cobalt'
                                : 'bg-black/[0.03] dark:bg-white/[0.05] border-black/10 dark:border-white/10'
                            }`}
                          >
                            {slot}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <button type="submit" disabled={savingCancel} className="btn-crimson w-full py-3.5">
              {savingCancel ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <span>
                  {suggestNewSlot
                    ? 'Confirmar e Enviar Sugestão de Horário'
                    : 'Confirmar Cancelamento'}
                </span>
              )}
            </button>
          </>
        )}
      </GlassModal>

      {/* ==================================================================== */}
      {/* MODAL C: AVISAR CLIENTE NO WHATSAPP IMEDIATO PÓS-CANCELAMENTO        */}
      {/* ==================================================================== */}
      <GlassModal
        open={Boolean(whatsAppNotifyPayload)}
        onClose={() => setWhatsAppNotifyPayload(null)}
        title="Status Atualizado na Agenda!"
        bodyClassName="space-y-4"
      >
        {whatsAppNotifyPayload && (
          <>
            <p className="text-xs text-zinc-600 dark:text-zinc-300">
              Envie agora a notificação formatada para{' '}
              <strong>{whatsAppNotifyPayload.clientName}</strong>:
            </p>

            <pre className="rounded-2xl bg-black/[0.05] dark:bg-zinc-950/75 p-3 text-[11px] font-sans whitespace-pre-wrap text-zinc-700 dark:text-zinc-200">
              {whatsAppNotifyPayload.message}
            </pre>

            <div className="space-y-2">
              <a
                href={buildWhatsAppLink(
                  whatsAppNotifyPayload.phone,
                  whatsAppNotifyPayload.message
                )}
                target="_blank"
                rel="noreferrer"
                onClick={() => setWhatsAppNotifyPayload(null)}
                className="btn-emerald w-full py-3.5 text-xs"
              >
                <MessageCircle className="w-4 h-4" />
                <span>Avisar cliente no WhatsApp</span>
              </a>
              <button
                type="button"
                onClick={() => setWhatsAppNotifyPayload(null)}
                className="btn-glass w-full py-2.5 text-xs"
              >
                Concluir
              </button>
            </div>
          </>
        )}
      </GlassModal>

      {/* ==================================================================== */}
      {/* MODAL D: BLOQUEAR FAIXA DE HORÁRIO OU FOLGA DO DIA                   */}
      {/* ==================================================================== */}
      <GlassModal
        open={blockModalOpen}
        onClose={() => setBlockModalOpen(false)}
        title={`Bloquear Agenda (${formatDateShortBR(selectedDate)})`}
        onSubmit={handleSaveBlock}
        bodyClassName="space-y-4"
      >
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              setBlockIsFullDay(false);
              setBlockReason('Horário de Almoço');
            }}
            className={`py-2.5 rounded-xl text-xs font-bold border ${
              !blockIsFullDay
                ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 border-transparent'
                : 'bg-black/[0.04] dark:bg-white/[0.06] border-transparent'
            }`}
          >
            Faixa de Horário
          </button>
          <button
            type="button"
            onClick={() => {
              setBlockIsFullDay(true);
              setBlockReason('Dia de Folga');
            }}
            className={`py-2.5 rounded-xl text-xs font-bold border ${
              blockIsFullDay
                ? 'bg-crimson text-white border-crimson'
                : 'bg-black/[0.04] dark:bg-white/[0.06] border-transparent'
            }`}
          >
            Dia Inteiro (Folga)
          </button>
        </div>

        {!blockIsFullDay && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Início</label>
              <input
                type="time"
                value={blockStart}
                onChange={(e) => setBlockStart(e.target.value)}
                className="glass-input text-xs"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Fim</label>
              <input
                type="time"
                value={blockEnd}
                onChange={(e) => setBlockEnd(e.target.value)}
                className="glass-input text-xs"
                required
              />
            </div>
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold mb-1">Motivo / Observação</label>
          <input
            type="text"
            value={blockReason}
            onChange={(e) => setBlockReason(e.target.value)}
            placeholder="Ex: Almoço, compromisso médico, folga..."
            className="glass-input text-xs"
            required
          />
        </div>

        <button type="submit" disabled={savingBlock} className="btn-crimson w-full py-3.5">
          {savingBlock ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Confirmar Bloqueio'}
        </button>
      </GlassModal>
    </motion.div>
  );
};
