import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  CalendarClock,
  CalendarX2,
  Check,
  Clock,
  Loader2,
  RotateCcw,
  Users,
  X
} from 'lucide-react';
import { toast } from 'sonner';
import {
  formatCurrency,
  formatDateFullBR,
  formatDateShortBR,
  getCurrentTimeMinutesBRT,
  getTodayISO,
  timeToMinutes
} from '../../lib/formatters';
import { cancelClientAppointment, respondToRescheduleProposal } from '../../services/api';
import { Appointment, ClientSession } from '../../types/domain';
import { BarberAvatar } from '../shared/BarberAvatar';
import { StatusBadge } from '../shared/StatusBadge';

interface ClientHistoryProps {
  client: ClientSession;
  appointments: Appointment[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onRebook: (barberId: string, serviceIds: string[]) => void;
  onStartNewBooking: () => void;
}

export const ClientHistory: React.FC<ClientHistoryProps> = ({
  client,
  appointments,
  loading,
  onRefresh,
  onRebook,
  onStartNewBooking
}) => {
  const [filter, setFilter] = useState<'upcoming' | 'past'>('upcoming');
  const [busyId, setBusyId] = useState<string | null>(null);

  const todayIso = getTodayISO();
  const nowMins = getCurrentTimeMinutesBRT();

  const isUpcomingActive = (a: Appointment) => {
    if (a.status === 'reschedule_suggested') return true;
    if (a.status !== 'confirmed') return false;
    return (
      a.appointment_date > todayIso ||
      (a.appointment_date === todayIso && timeToMinutes(a.end_time) >= nowMins)
    );
  };

  const upcomingList = appointments
    .filter(isUpcomingActive)
    .sort((a, b) =>
      `${a.appointment_date} ${a.start_time}`.localeCompare(`${b.appointment_date} ${b.start_time}`)
    );

  const pastList = appointments
    .filter((a) => !isUpcomingActive(a))
    .sort((a, b) =>
      `${b.appointment_date} ${b.start_time}`.localeCompare(`${a.appointment_date} ${a.start_time}`)
    );

  const visibleList = filter === 'upcoming' ? upcomingList : pastList;

  const handleCancel = async (appt: Appointment) => {
    setBusyId(appt.id);
    try {
      await cancelClientAppointment(
        client.id,
        client.phone,
        client.session_token,
        appt.id,
        'Cancelado pelo cliente'
      );
      toast.success('Agendamento cancelado com sucesso.');
      await onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao cancelar agendamento.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRescheduleDecision = async (apptId: string, accept: boolean) => {
    setBusyId(apptId);
    try {
      await respondToRescheduleProposal(
        client.id,
        client.phone,
        client.session_token,
        apptId,
        accept
      );
      toast.success(
        accept
          ? 'Novo horário confirmado na agenda!'
          : 'Sugestão recusada. O horário foi movido para cancelados.'
      );
      await onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao responder remarcação.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-4"
    >
      {/* Header & Filter Pills */}
      <div className="glass-card rounded-3xl p-4">
        <h1 className="font-display text-2xl font-bold uppercase tracking-wide text-zinc-900 dark:text-white mb-3">
          Meus Agendamentos
        </h1>

        <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-black/[0.04] dark:bg-white/[0.05]">
          <button
            type="button"
            onClick={() => setFilter('upcoming')}
            className={`py-2.5 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 ${
              filter === 'upcoming'
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm'
                : 'text-zinc-500 dark:text-zinc-400'
            }`}
          >
            <span>Próximos</span>
            <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-cobalt/15 text-cobalt dark:text-blue-300 tabular-nums">
              {upcomingList.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setFilter('past')}
            className={`py-2.5 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 ${
              filter === 'past'
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm'
                : 'text-zinc-500 dark:text-zinc-400'
            }`}
          >
            <span>Anteriores / Cancelados</span>
            <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-black/[0.07] dark:bg-white/[0.1] tabular-nums">
              {pastList.length}
            </span>
          </button>
        </div>
      </div>

      {/* Appointment Cards */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="glass-card rounded-3xl p-5 h-32 animate-pulse" />
          ))}
        </div>
      ) : visibleList.length === 0 ? (
        <div className="glass-card rounded-3xl p-8 text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-black/[0.04] dark:bg-white/[0.06] flex items-center justify-center text-zinc-400">
            <CalendarX2 className="w-6 h-6" />
          </div>
          <div>
            <p className="text-sm font-bold text-zinc-800 dark:text-zinc-100">
              {filter === 'upcoming'
                ? 'Nenhum agendamento futuro no momento'
                : 'Nenhum registro anterior encontrado'}
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              {filter === 'upcoming'
                ? 'Que tal garantir seu próximo corte na Iris Barber agora?'
                : 'Seus cortes concluídos e cancelados aparecerão aqui.'}
            </p>
          </div>
          {filter === 'upcoming' && (
            <button
              type="button"
              onClick={onStartNewBooking}
              className="btn-crimson px-5 py-2.5 text-xs"
            >
              Agendar Horário
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {visibleList.map((appt) => {
            const isBusy = busyId === appt.id;
            const serviceIds = appt.services
              .map((s) => s.service_id)
              .filter((id): id is string => Boolean(id));

            return (
              <div
                key={appt.id}
                className={`glass-card rounded-3xl p-4 space-y-3 ${
                  appt.status === 'reschedule_suggested'
                    ? 'border-amber-500/40 dark:border-amber-400/35'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <StatusBadge status={appt.status} />
                  <span className="font-display text-base font-bold text-zinc-900 dark:text-white tabular-nums">
                    {formatCurrency(appt.total_price)}
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <BarberAvatar
                    name={appt.barber?.name || 'Barbeiro'}
                    avatarUrl={appt.barber?.avatar_url}
                    size="md"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-zinc-900 dark:text-white truncate">
                      {appt.services.map((s) => s.service_name).join(' + ')}
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      Barbeiro: <strong>{appt.barber?.name}</strong> ({appt.barber?.instagram})
                    </p>
                    {appt.for_other && appt.beneficiary_name && (
                      <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-cobalt dark:text-blue-300">
                        <Users className="w-3 h-3" />
                        Corte para: {appt.beneficiary_name}
                        {appt.beneficiary_relation ? ` (${appt.beneficiary_relation})` : ''}
                      </p>
                    )}
                  </div>
                </div>

                <div className="rounded-2xl bg-black/[0.03] dark:bg-white/[0.04] px-3.5 py-2.5 flex items-center justify-between text-xs">
                  <span className="font-semibold capitalize text-zinc-700 dark:text-zinc-200">
                    {formatDateShortBR(appt.appointment_date)} •{' '}
                    {formatDateFullBR(appt.appointment_date)}
                  </span>
                  <span className="inline-flex items-center gap-1 font-bold text-zinc-900 dark:text-white tabular-nums">
                    <Clock className="w-3.5 h-3.5 text-crimson" />
                    {appt.start_time}
                  </span>
                </div>

                {/* Cancellation Reason Box */}
                {appt.cancel_reason && (
                  <div className="rounded-2xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/10 dark:border-white/10 p-3 text-xs text-zinc-600 dark:text-zinc-300 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold">Motivo: </span>
                      {appt.cancel_reason}
                    </div>
                  </div>
                )}

                {/* Interactive Reschedule Proposal Block */}
                {appt.status === 'reschedule_suggested' && appt.suggested_date && (
                  <div className="rounded-2xl bg-amber-500/10 border border-amber-500/25 p-3.5 space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <div>
                        <span className="text-amber-700 dark:text-amber-300 font-semibold block">
                          Novo horário sugerido pelo barbeiro:
                        </span>
                        <span className="text-sm font-bold text-zinc-900 dark:text-white capitalize">
                          {formatDateShortBR(appt.suggested_date)} (
                          {formatDateFullBR(appt.suggested_date)}) às {appt.suggested_start_time}
                        </span>
                      </div>
                      <CalendarClock className="w-5 h-5 text-amber-500 shrink-0" />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleRescheduleDecision(appt.id, true)}
                        className="btn-emerald py-2.5 text-xs"
                      >
                        {isBusy ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Aceitar Novo Horário</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleRescheduleDecision(appt.id, false)}
                        className="btn-glass py-2.5 text-xs text-rose-600 dark:text-rose-400"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Recusar</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Action buttons per status */}
                {appt.status === 'confirmed' && isUpcomingActive(appt) && (
                  <div className="pt-1 flex justify-end">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleCancel(appt)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-500/10 hover:bg-rose-500/15 border border-rose-500/20 transition"
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <X className="w-3.5 h-3.5" />
                      )}
                      <span>Cancelar horário</span>
                    </button>
                  </div>
                )}

                {!isUpcomingActive(appt) && (
                  <div className="pt-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => onRebook(appt.barber_id, serviceIds)}
                      className="btn-glass py-2 px-3.5 text-xs"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-crimson" />
                      <span>Agendar novamente</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </motion.div>
  );
};
