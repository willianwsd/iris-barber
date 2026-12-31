import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowRight,
  CalendarCheck2,
  CalendarClock,
  CalendarPlus,
  Check,
  History,
  Loader2,
  LogOut,
  MapPin,
  Users,
  X
} from 'lucide-react';
import { toast } from 'sonner';
import {
  formatCurrency,
  formatDateShortBR,
  getShopStatusNow,
  getTodayISO,
  SHOP_INFO
} from '../../lib/formatters';
import { respondToRescheduleProposal } from '../../services/api';
import { Appointment, ClientSession } from '../../types/domain';
import { BarberAvatar } from '../shared/BarberAvatar';
import { IrisLogoBadge } from '../shared/IrisLogoBadge';
import { PwaInstallBanner } from '../shared/PwaInstallBanner';
import { StatusBadge } from '../shared/StatusBadge';

interface ClientHubProps {
  client: ClientSession;
  appointments: Appointment[];
  loading: boolean;
  onStartBooking: () => void;
  onOpenHistory: () => void;
  onLogout: () => void;
  onRefresh: () => Promise<void>;
}

export const ClientHub: React.FC<ClientHubProps> = ({
  client,
  appointments,
  loading,
  onStartBooking,
  onOpenHistory,
  onLogout,
  onRefresh
}) => {
  const [respondingId, setRespondingId] = useState<string | null>(null);
  const shopStatus = getShopStatusNow();
  const todayIso = getTodayISO();
  const firstName = client.name.split(' ')[0] || client.name;

  const rescheduleProposals = appointments.filter((a) => a.status === 'reschedule_suggested');
  const activeConfirmed = appointments
    .filter((a) => a.status === 'confirmed' && a.appointment_date >= todayIso)
    .sort((a, b) =>
      `${a.appointment_date} ${a.start_time}`.localeCompare(`${b.appointment_date} ${b.start_time}`)
    );

  const handleRespondReschedule = async (apptId: string, accept: boolean) => {
    setRespondingId(apptId);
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
          ? 'Novo horário confirmado automaticamente na agenda!'
          : 'Sugestão recusada. O agendamento foi encerrado.'
      );
      await onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao responder proposta.');
    } finally {
      setRespondingId(null);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="space-y-4"
    >
      <PwaInstallBanner />

      {/* Greeting & Shop Status Header Card */}
      <div className="glass-card rounded-3xl p-5">
        <div className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 px-3 py-1 rounded-2xl text-[11px] font-semibold bg-black/[0.04] dark:bg-white/[0.06] border border-black/10 dark:border-white/12 mb-3">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                shopStatus.isOpen ? 'bg-emerald animate-pulse' : 'bg-zinc-400'
              }`}
            />
            <span className={shopStatus.isOpen ? 'text-emerald-600 dark:text-emerald-400' : ''}>
              {shopStatus.badge}
            </span>
          </span>
          <span className="text-zinc-400">•</span>
          <span className="text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
            {shopStatus.detail}
          </span>
        </div>

        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-2xl sm:text-3xl font-bold uppercase tracking-tight text-zinc-900 dark:text-white">
              Fala, {firstName}!
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums mt-1 flex flex-wrap items-center gap-x-1">
              <span>WhatsApp conectado:</span>
              <span className="whitespace-nowrap font-semibold text-zinc-700 dark:text-zinc-200">
                {client.phone}
              </span>
            </p>
          </div>

          <button
            type="button"
            onClick={onLogout}
            title="Trocar número / Sair"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 bg-black/[0.04] dark:bg-white/[0.06] border border-black/10 dark:border-white/10 text-zinc-600 dark:text-zinc-300 hover:text-crimson transition"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            <span>Trocar</span>
          </button>
        </div>

        <div className="mt-4 pt-3.5 border-t border-black/[0.07] dark:border-white/[0.09] flex items-start justify-between gap-2 text-xs text-zinc-600 dark:text-zinc-400">
          <a
            href={SHOP_INFO.mapsUrl}
            target="_blank"
            rel="noreferrer"
            className="flex items-start gap-2 hover:text-crimson dark:hover:text-white transition"
          >
            <MapPin className="w-3.5 h-3.5 text-crimson shrink-0 mt-0.5" />
            <span>{SHOP_INFO.address}</span>
          </a>
        </div>
      </div>

      {/* Priority Highlight 1: Barber Reschedule Proposal */}
      {rescheduleProposals.map((proposal) => (
        <motion.div
          key={proposal.id}
          initial={{ opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          className="glass-card rounded-3xl p-5 border-amber-500/40 dark:border-amber-400/35 relative overflow-hidden"
        >
          <div className="absolute -right-8 -top-8 w-28 h-28 rounded-full bg-amber-500/15 blur-2xl pointer-events-none" />

          <div className="flex items-center justify-between gap-2 mb-3">
            <StatusBadge status="reschedule_suggested" />
            <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
              Ação necessária
            </span>
          </div>

          <div className="flex items-center gap-3 mb-3">
            <BarberAvatar
              name={proposal.barber?.name || 'Barbeiro'}
              avatarUrl={proposal.barber?.avatar_url}
              size="md"
            />
            <div>
              <p className="text-sm font-bold text-zinc-900 dark:text-white">
                {proposal.barber?.name} sugeriu um novo horário
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {proposal.services.map((s) => s.service_name).join(' + ')} •{' '}
                {formatCurrency(proposal.total_price)}
              </p>
            </div>
          </div>

          {proposal.cancel_reason && (
            <div className="rounded-2xl bg-amber-500/10 border border-amber-500/20 p-3 mb-3 text-xs text-zinc-700 dark:text-zinc-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold">Motivo informado: </span>
                {proposal.cancel_reason}
              </div>
            </div>
          )}

          <div className="rounded-2xl bg-black/[0.04] dark:bg-white/[0.05] p-3 mb-3.5 flex items-center justify-between text-xs">
            <div>
              <span className="text-zinc-500 dark:text-zinc-400 block text-[11px]">
                Novo horário proposto:
              </span>
              <span className="font-bold text-sm text-zinc-900 dark:text-white capitalize">
                {proposal.suggested_date ? formatDateShortBR(proposal.suggested_date) : ''} às{' '}
                {proposal.suggested_start_time}
              </span>
            </div>
            <CalendarClock className="w-5 h-5 text-amber-500" />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={respondingId === proposal.id}
              onClick={() => handleRespondReschedule(proposal.id, true)}
              className="btn-emerald py-2.5 text-xs"
            >
              {respondingId === proposal.id ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <span>Aceitar Novo Horário</span>
                </>
              )}
            </button>
            <button
              type="button"
              disabled={respondingId === proposal.id}
              onClick={() => handleRespondReschedule(proposal.id, false)}
              className="btn-glass py-2.5 text-xs text-rose-600 dark:text-rose-400"
            >
              <X className="w-4 h-4" />
              <span>Recusar</span>
            </button>
          </div>
        </motion.div>
      ))}

      {/* Priority Highlight 2: Active Confirmed Appointment(s) */}
      {activeConfirmed.length > 0 && (
        <div className="glass-card rounded-3xl p-5 border-cobalt/30 dark:border-cobalt/35 relative overflow-hidden">
          <div className="absolute -right-8 -top-8 w-28 h-28 rounded-full bg-cobalt/15 blur-2xl pointer-events-none" />

          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <StatusBadge status="confirmed" />
              {activeConfirmed.length > 1 && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-black/[0.06] dark:bg-white/[0.1] text-zinc-700 dark:text-zinc-200">
                  +{activeConfirmed.length - 1} agendado(s)
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={onOpenHistory}
              className="text-xs font-semibold text-cobalt dark:text-blue-400 hover:underline"
            >
              Gerenciar
            </button>
          </div>

          {(() => {
            const next = activeConfirmed[0];
            return (
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <BarberAvatar
                    name={next.barber?.name || 'Barbeiro'}
                    avatarUrl={next.barber?.avatar_url}
                    size="md"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-zinc-900 dark:text-white truncate">
                      {next.services.map((s) => s.service_name).join(' + ')}
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                      com <strong>{next.barber?.name}</strong>
                    </p>
                    {next.for_other && next.beneficiary_name && (
                      <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-cobalt dark:text-blue-300">
                        <Users className="w-3 h-3" />
                        Para {next.beneficiary_name}
                        {next.beneficiary_relation ? ` (${next.beneficiary_relation})` : ''}
                      </p>
                    )}
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <p className="text-xs font-semibold capitalize text-zinc-600 dark:text-zinc-300">
                    {formatDateShortBR(next.appointment_date)}
                  </p>
                  <p className="font-display text-xl font-bold text-zinc-900 dark:text-white tabular-nums">
                    {next.start_time}
                  </p>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* Two Large Primary Action Cards in Glassmorphism */}
      <div className="grid grid-cols-1 gap-3.5">
        <button
          type="button"
          onClick={onStartBooking}
          className="group relative overflow-hidden glass-card rounded-3xl p-5 text-left hover:border-crimson/45 transition-all active:scale-[0.99]"
        >
          <div className="absolute -right-6 -bottom-6 w-32 h-32 rounded-full bg-crimson/15 group-hover:bg-crimson/25 blur-2xl transition pointer-events-none" />
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#E11D48] to-[#BE123C] text-white flex items-center justify-center shadow-lg shadow-crimson/25 shrink-0">
                <CalendarPlus className="w-6 h-6" />
              </div>
              <div>
                <h2 className="font-display text-xl font-bold uppercase tracking-wide text-zinc-900 dark:text-white">
                  Agendar Horário
                </h2>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
                  Escolha seu barbeiro, serviço e garanta seu horário para você ou familiar
                </p>
              </div>
            </div>
            <div className="w-9 h-9 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] flex items-center justify-center shrink-0 group-hover:translate-x-0.5 transition">
              <ArrowRight className="w-4 h-4 text-zinc-700 dark:text-white" />
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenHistory}
          className="group relative overflow-hidden glass-card rounded-3xl p-5 text-left hover:border-cobalt/45 transition-all active:scale-[0.99]"
        >
          <div className="absolute -right-6 -bottom-6 w-32 h-32 rounded-full bg-cobalt/15 group-hover:bg-cobalt/25 blur-2xl transition pointer-events-none" />
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#2563EB] to-[#1D4ED8] text-white flex items-center justify-center shadow-lg shadow-cobalt/25 shrink-0">
                <History className="w-6 h-6" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-xl font-bold uppercase tracking-wide text-zinc-900 dark:text-white">
                    Ver Histórico
                  </h2>
                  {!loading && appointments.length > 0 && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-cobalt/15 text-cobalt dark:text-blue-300 tabular-nums">
                      {appointments.length}
                    </span>
                  )}
                </div>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
                  Acompanhe próximos agendamentos, remarcações e cortes anteriores
                </p>
              </div>
            </div>
            <div className="w-9 h-9 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] flex items-center justify-center shrink-0 group-hover:translate-x-0.5 transition">
              <ArrowRight className="w-4 h-4 text-zinc-700 dark:text-white" />
            </div>
          </div>
        </button>
      </div>

      {/* Info Footer Card */}
      <div className="glass-card-subtle rounded-2xl p-4 flex items-center justify-between gap-3 text-xs text-zinc-600 dark:text-zinc-300">
        <div className="flex items-center gap-2.5">
          <IrisLogoBadge size="xs" />
          <span className="font-medium">{SHOP_INFO.scheduleText}</span>
        </div>
        <CalendarCheck2 className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0" />
      </div>
    </motion.div>
  );
};
