import React from 'react';
import { formatCurrency } from '../../lib/formatters';

interface RechartsPayloadEntry {
  name?: string;
  dataKey?: string | number;
  value?: number | string;
  color?: string;
  payload?: {
    color?: string;
    count?: number;
    pct?: number;
    bruto?: number;
    lucro?: number;
  };
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: RechartsPayloadEntry[];
  label?: string | number;
  variant: 'daily_profit' | 'payment_method';
}

export const ChartTooltip: React.FC<ChartTooltipProps> = ({
  active,
  payload,
  label,
  variant
}) => {
  if (!active || !payload || payload.length === 0) {
    return null;
  }

  const first = payload[0];
  const rawVal = Number(first?.value ?? 0);

  if (variant === 'daily_profit') {
    const bruto = Number(first?.payload?.bruto ?? 0);
    return (
      <div className="rounded-2xl px-3.5 py-2.5 shadow-xl border backdrop-blur-xl bg-white/95 dark:bg-zinc-950/90 border-black/10 dark:border-white/15 min-w-[155px]">
        <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 mb-1.5">
          Dia {label}
        </p>

        <div className="space-y-1">
          <div className="flex items-center justify-between gap-4 text-xs">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
              <span className="w-2 h-2 rounded-full bg-emerald shrink-0" />
              Lucro Líquido
            </span>
            <span className="font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
              {formatCurrency(rawVal)}
            </span>
          </div>

          {bruto !== rawVal && bruto > 0 && (
            <div className="flex items-center justify-between gap-4 text-xs">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                <span className="w-2 h-2 rounded-full bg-zinc-400 dark:bg-zinc-500 shrink-0" />
                Faturamento Bruto
              </span>
              <span className="font-bold tabular-nums text-zinc-950 dark:text-white">
                {formatCurrency(bruto)}
              </span>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Payment method distribution tooltip
  const dotColor = first?.payload?.color || first?.color || '#10B981';
  const count = Number(first?.payload?.count ?? 0);
  const pct = Number(first?.payload?.pct ?? 0);
  const salesLabel = count === 1 ? '1 venda' : `${count} vendas`;

  return (
    <div className="rounded-2xl px-3.5 py-2.5 shadow-xl border backdrop-blur-xl bg-white/95 dark:bg-zinc-950/90 border-black/10 dark:border-white/15 min-w-[160px]">
      <div className="flex items-center justify-between gap-3 mb-1.5">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0"
            style={{ backgroundColor: dotColor }}
          />
          {label}
        </span>
        <span className="text-[11px] font-semibold tabular-nums text-zinc-500 dark:text-zinc-400">
          {pct}%
        </span>
      </div>

      <div className="flex items-baseline justify-between gap-4">
        <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
          Total ({salesLabel})
        </span>
        <span className="text-xs font-bold tabular-nums text-zinc-950 dark:text-white">
          {formatCurrency(rawVal)}
        </span>
      </div>
    </div>
  );
};
