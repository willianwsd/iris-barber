import React from 'react';
import { AppointmentStatus } from '../../types/domain';

export const StatusBadge: React.FC<{ status: AppointmentStatus }> = ({ status }) => {
  const config: Record<
    AppointmentStatus,
    { label: string; className: string; dotClass: string }
  > = {
    confirmed: {
      label: 'Confirmado',
      className:
        'bg-cobalt/12 text-blue-700 dark:text-blue-300 border-cobalt/25',
      dotClass: 'bg-cobalt'
    },
    completed: {
      label: 'Concluído',
      className:
        'bg-emerald/15 text-emerald-700 dark:text-emerald-300 border-emerald/30',
      dotClass: 'bg-emerald'
    },
    cancelled_by_client: {
      label: 'Cancelado pelo Cliente',
      className:
        'bg-zinc-500/12 text-zinc-700 dark:text-zinc-300 border-zinc-400/25',
      dotClass: 'bg-zinc-400'
    },
    cancelled_by_barber: {
      label: 'Cancelado pelo Barbeiro',
      className:
        'bg-crimson/12 text-rose-700 dark:text-rose-300 border-crimson/25',
      dotClass: 'bg-crimson'
    },
    reschedule_suggested: {
      label: 'Novo Horário Sugerido',
      className:
        'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30',
      dotClass: 'bg-amber-500 animate-pulse'
    }
  };

  const c = config[status] || config.confirmed;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${c.className}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${c.dotClass}`} />
      {c.label}
    </span>
  );
};
