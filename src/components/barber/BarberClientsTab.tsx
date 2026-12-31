import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  CalendarClock,
  ChevronRight,
  MessageCircle,
  Repeat,
  Search,
  UserX,
  Users
} from 'lucide-react';
import {
  buildWhatsAppLink,
  formatCurrency,
  formatDateFullBR
} from '../../lib/formatters';
import { Barber, ClientRadarItem } from '../../types/domain';
import { GlassModal } from '../shared/GlassModal';
import { StatusBadge } from '../shared/StatusBadge';

interface BarberClientsTabProps {
  barber: Barber;
  clientsRadar: ClientRadarItem[];
  loading: boolean;
}

export const BarberClientsTab: React.FC<BarberClientsTabProps> = ({
  barber,
  clientsRadar,
  loading
}) => {
  const [filter, setFilter] = useState<'multiple_active' | 'frequent' | 'cancelled'>(
    'multiple_active'
  );
  const [search, setSearch] = useState('');
  const [selectedClient, setSelectedClient] = useState<ClientRadarItem | null>(null);

  const counts = useMemo(
    () => ({
      multiple_active: clientsRadar.filter((c) => c.active_count >= 2).length,
      frequent: clientsRadar.filter((c) => c.completed_count >= 2).length,
      cancelled: clientsRadar.filter((c) => c.cancelled_count >= 1).length
    }),
    [clientsRadar]
  );

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clientsRadar
      .filter((c) => {
        if (q && !c.name.toLowerCase().includes(q) && !c.phone.includes(q)) return false;
        if (filter === 'multiple_active') return c.active_count >= 2;
        if (filter === 'frequent') return c.completed_count >= 2;
        return c.cancelled_count >= 1;
      })
      .sort((a, b) => {
        if (filter === 'multiple_active') {
          return b.active_count - a.active_count;
        }
        if (filter === 'frequent') {
          return b.completed_count - a.completed_count || b.total_spent - a.total_spent;
        }
        return b.cancelled_count - a.cancelled_count;
      });
  }, [clientsRadar, filter, search]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-4"
    >
      <div>
        <h2 className="font-display text-xl font-bold uppercase tracking-wide text-zinc-900 dark:text-white">
          Clientes & Recorrência
        </h2>
        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
          Radar de múltiplos agendamentos ativos, fidelidade e cancelamentos
        </p>
      </div>

      {/* Search Input */}
      <div className="relative">
        <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar cliente por nome ou WhatsApp..."
          className="glass-input pl-10 text-xs"
        />
      </div>

      {/* 3 Dedicated Filter Tabs */}
      <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl glass-card">
        <button
          type="button"
          onClick={() => setFilter('multiple_active')}
          className={`py-2 px-2 rounded-xl text-[11px] font-bold transition flex flex-col items-center gap-0.5 ${
            filter === 'multiple_active'
              ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 shadow-sm'
              : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <span>Múltiplos Ativos</span>
          <span className="text-[10px] opacity-80 tabular-nums">({counts.multiple_active})</span>
        </button>

        <button
          type="button"
          onClick={() => setFilter('frequent')}
          className={`py-2 px-2 rounded-xl text-[11px] font-bold transition flex flex-col items-center gap-0.5 ${
            filter === 'frequent'
              ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 shadow-sm'
              : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <span>Recorrentes</span>
          <span className="text-[10px] opacity-80 tabular-nums">({counts.frequent})</span>
        </button>

        <button
          type="button"
          onClick={() => setFilter('cancelled')}
          className={`py-2 px-2 rounded-xl text-[11px] font-bold transition flex flex-col items-center gap-0.5 ${
            filter === 'cancelled'
              ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 shadow-sm'
              : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <span>Cancelamentos</span>
          <span className="text-[10px] opacity-80 tabular-nums">({counts.cancelled})</span>
        </button>
      </div>

      {/* Client Cards */}
      {loading && clientsRadar.length === 0 ? (
        <div className="space-y-2.5">
          {[1, 2, 3].map((n) => (
            <div key={n} className="glass-card rounded-3xl p-5 h-24 animate-pulse" />
          ))}
        </div>
      ) : filteredList.length === 0 ? (
        <div className="glass-card rounded-3xl p-8 text-center space-y-2">
          <Users className="w-8 h-8 text-zinc-400 mx-auto" />
          <p className="text-sm font-bold text-zinc-800 dark:text-zinc-200">
            Nenhum cliente neste filtro
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {filter === 'multiple_active'
              ? 'Clientes com 2 ou mais agendamentos futuros (ex: próprio + filho/irmão) aparecem aqui.'
              : filter === 'frequent'
                ? 'Clientes com 2 ou mais cortes concluídos com você aparecem aqui.'
                : 'Clientes com histórico de cancelamento aparecem aqui.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredList.map((c) => (
            <button
              key={c.client_id}
              type="button"
              onClick={() => setSelectedClient(c)}
              className="w-full text-left glass-card rounded-3xl p-4 hover:border-crimson/40 transition flex items-center justify-between gap-3"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-zinc-900 dark:text-white truncate">{c.name}</p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">{c.phone}</p>

                <div className="mt-2 flex flex-wrap gap-1.5">
                  {c.active_count >= 2 && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                      <CalendarClock className="w-3 h-3" />
                      {c.active_count} agendamentos ativos
                    </span>
                  )}
                  {c.completed_count > 0 && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald/15 text-emerald-700 dark:text-emerald-300">
                      <Repeat className="w-3 h-3" />
                      {c.completed_count} {c.completed_count === 1 ? 'corte' : 'cortes'} •{' '}
                      {formatCurrency(c.total_spent)}
                    </span>
                  )}
                  {c.cancelled_count > 0 && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-600 dark:text-rose-300">
                      <UserX className="w-3 h-3" />
                      {c.cancelled_count} cancelado(s)
                    </span>
                  )}
                </div>
              </div>

              <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />
            </button>
          ))}
        </div>
      )}

      {/* Client Full History Drawer / Modal */}
      <GlassModal
        open={Boolean(selectedClient)}
        onClose={() => setSelectedClient(null)}
        title={selectedClient?.name}
        subtitle={selectedClient?.phone}
        bodyClassName="space-y-4"
      >
        {selectedClient && (
          <>
            {/* Client Summary Metrics with this Barber */}
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-2xl bg-black/[0.04] dark:bg-white/[0.05] p-2.5">
                <span className="text-[10px] text-zinc-500 block">Cortes Feitos</span>
                <span className="font-display text-lg font-bold text-zinc-900 dark:text-white tabular-nums">
                  {selectedClient.completed_count}
                </span>
              </div>
              <div className="rounded-2xl bg-emerald/12 border border-emerald/25 p-2.5">
                <span className="text-[10px] text-emerald-700 dark:text-emerald-300 block">
                  Total Gasto
                </span>
                <span className="font-display text-lg font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {formatCurrency(selectedClient.total_spent)}
                </span>
              </div>
              <div className="rounded-2xl bg-black/[0.04] dark:bg-white/[0.05] p-2.5">
                <span className="text-[10px] text-zinc-500 block">Ativos Agora</span>
                <span className="font-display text-lg font-bold text-cobalt dark:text-blue-400 tabular-nums">
                  {selectedClient.active_count}
                </span>
              </div>
            </div>

            {selectedClient.phone && (
              <a
                href={buildWhatsAppLink(
                  selectedClient.phone,
                  `Fala, ${selectedClient.name.split(' ')[0]}! Aqui é o ${barber.name} da Iris Barber.`
                )}
                target="_blank"
                rel="noreferrer"
                className="btn-emerald w-full py-2.5 text-xs"
              >
                <MessageCircle className="w-4 h-4" />
                <span>Chamar no WhatsApp</span>
              </a>
            )}

            {/* Complete History Timeline (last 25 records aggregated server-side) */}
            <div className="space-y-2 pt-2 border-t border-black/10 dark:border-white/10">
              <p className="text-xs font-bold uppercase tracking-wider text-zinc-500">
                Histórico Recente com Você ({selectedClient.recent_records.length})
              </p>

              {selectedClient.recent_records.map((rec) => (
                <div
                  key={rec.id}
                  className="rounded-2xl bg-black/[0.03] dark:bg-white/[0.04] p-3 space-y-1.5 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <StatusBadge status={rec.status} />
                    <span className="font-bold tabular-nums">
                      {formatCurrency(rec.total_price)}
                    </span>
                  </div>
                  <p className="font-semibold text-zinc-900 dark:text-white">
                    {rec.services_summary}
                  </p>
                  {rec.for_other && rec.beneficiary_name && (
                    <p className="text-[11px] text-cobalt dark:text-blue-300 font-medium">
                      Para: {rec.beneficiary_name}
                      {rec.beneficiary_relation ? ` (${rec.beneficiary_relation})` : ''}
                    </p>
                  )}
                  <p className="text-[11px] text-zinc-500 tabular-nums">
                    {formatDateFullBR(rec.appointment_date)} às {rec.start_time}
                  </p>
                </div>
              ))}
            </div>
          </>
        )}
      </GlassModal>
    </motion.div>
  );
};
