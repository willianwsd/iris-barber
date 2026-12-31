import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowDownRight,
  ArrowUpRight,
  Award,
  Banknote,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Copy,
  CreditCard,
  Download,
  Loader2,
  MessageCircle,
  Plus,
  QrCode,
  Receipt,
  Settings2,
  Share2,
  Sparkles,
  Trash2,
  TrendingUp,
  Wallet
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { toast } from 'sonner';
import { useTheme } from '../../context/ThemeContext';
import {
  buildWhatsAppLink,
  formatCurrency,
  formatDateFullBR,
  formatDateShortBR,
  getMonthRangeISO,
  getTodayISO,
  parseISODateLocal,
  paymentMethodLabel
} from '../../lib/formatters';
import {
  createBarberExpense,
  createWalkInSale,
  deleteBarberExpense,
  deleteBarberSale,
  fetchBarberExpensesByRange,
  fetchBarberFinancialSettings,
  fetchBarberSalesByRange,
  fetchBarberServices,
  upsertBarberFinancialSettings
} from '../../services/api';
import {
  Barber,
  BarberExpense,
  BarberFinancialSettings,
  ExpenseCategory,
  GainMode,
  PaymentMethod,
  Sale,
  ServiceItem
} from '../../types/domain';
import { ChartTooltip } from '../shared/ChartTooltip';
import { GlassModal } from '../shared/GlassModal';

interface BarberDashboardTabProps {
  barber: Barber;
  refreshSignal: number;
}

const MONTH_NAMES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro'
];

const QUICK_PRODUCTS = [
  { name: 'Pomada Modeladora Matte', price: 30 },
  { name: 'Pomada Efeito Teia / Brilho', price: 30 },
  { name: 'Óleo Hidratante para Barba', price: 35 },
  { name: 'Minoxidil / Tônico Capilar', price: 55 }
];

export const BarberDashboardTab: React.FC<BarberDashboardTabProps> = ({
  barber,
  refreshSignal
}) => {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const todayIso = getTodayISO();
  const todayDate = parseISODateLocal(todayIso);

  const [selectedDay, setSelectedDay] = useState<string>(todayIso);
  const [selectedYear, setSelectedYear] = useState<number>(todayDate.getFullYear());
  const [selectedMonth0, setSelectedMonth0] = useState<number>(todayDate.getMonth());

  const [finSettings, setFinSettings] = useState<BarberFinancialSettings>({
    barber_id: barber.id,
    gain_mode: 'autonomous',
    commission_percentage: 100,
    monthly_goal: 6500
  });
  const [services, setServices] = useState<ServiceItem[]>([]);

  const [daySales, setDaySales] = useState<Sale[]>([]);
  const [dayExpenses, setDayExpenses] = useState<BarberExpense[]>([]);

  const [monthSales, setMonthSales] = useState<Sale[]>([]);
  const [monthExpenses, setMonthExpenses] = useState<BarberExpense[]>([]);
  const [prevMonthSales, setPrevMonthSales] = useState<Sale[]>([]);
  const [prevMonthExpenses, setPrevMonthExpenses] = useState<BarberExpense[]>([]);
  const [loading, setLoading] = useState(true);

  // Modals
  const [walkInModalOpen, setWalkInModalOpen] = useState(false);
  const [configModalOpen, setConfigModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);

  // Walk-in form state + M3 idempotencyKey
  const [walkInType, setWalkInType] = useState<'walk_in' | 'product'>('walk_in');
  const [walkInClientName, setWalkInClientName] = useState('');
  const [walkInCustomName, setWalkInCustomName] = useState('');
  const [walkInPrice, setWalkInPrice] = useState('');
  const [walkInPayment, setWalkInPayment] = useState<PaymentMethod>('pix');
  const [walkInIdempotencyKey, setWalkInIdempotencyKey] = useState<string>('');
  const [savingWalkIn, setSavingWalkIn] = useState(false);

  // M3 Safe Delete states (confirmation + anti-double-click lock)
  const [confirmDeleteSaleId, setConfirmDeleteSaleId] = useState<string | null>(null);
  const [deletingSaleId, setDeletingSaleId] = useState<string | null>(null);
  const [confirmDeleteExpenseId, setConfirmDeleteExpenseId] = useState<string | null>(null);
  const [deletingExpenseId, setDeletingExpenseId] = useState<string | null>(null);

  // Profit config & expense form state
  const [draftGainMode, setDraftGainMode] = useState<GainMode>('autonomous');
  const [draftCommPct, setDraftCommPct] = useState<string>('70');
  const [draftGoal, setDraftGoal] = useState<string>('6500');
  const [savingConfig, setSavingConfig] = useState(false);

  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('insumos');
  const [expDate, setExpDate] = useState(todayIso);
  const [savingExpense, setSavingExpense] = useState(false);

  const loadDashboardData = useCallback(async () => {
    setLoading(true);
    try {
      const currRange = getMonthRangeISO(selectedYear, selectedMonth0);
      const prevMonthDate = new Date(selectedYear, selectedMonth0 - 1, 1);
      const prevRange = getMonthRangeISO(prevMonthDate.getFullYear(), prevMonthDate.getMonth());

      const [
        settingsRes,
        svcRes,
        dSales,
        dExp,
        mSales,
        mExp,
        pmSales,
        pmExp
      ] = await Promise.all([
        fetchBarberFinancialSettings(barber.id),
        fetchBarberServices(barber.id, false),
        fetchBarberSalesByRange(barber.id, selectedDay, selectedDay),
        fetchBarberExpensesByRange(barber.id, selectedDay, selectedDay),
        fetchBarberSalesByRange(barber.id, currRange.startDate, currRange.endDate),
        fetchBarberExpensesByRange(barber.id, currRange.startDate, currRange.endDate),
        fetchBarberSalesByRange(barber.id, prevRange.startDate, prevRange.endDate),
        fetchBarberExpensesByRange(barber.id, prevRange.startDate, prevRange.endDate)
      ]);

      setFinSettings(settingsRes);
      setDraftGainMode(settingsRes.gain_mode);
      setDraftCommPct(String(settingsRes.commission_percentage));
      setDraftGoal(String(settingsRes.monthly_goal));

      setServices(svcRes);
      setDaySales(dSales);
      setDayExpenses(dExp);
      setMonthSales(mSales);
      setMonthExpenses(mExp);
      setPrevMonthSales(pmSales);
      setPrevMonthExpenses(pmExp);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao carregar dados financeiros.');
    } finally {
      setLoading(false);
    }
  }, [barber.id, selectedDay, selectedYear, selectedMonth0]);

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData, refreshSignal]);

  const effectiveRate =
    finSettings.gain_mode === 'autonomous'
      ? 1
      : Math.min(100, Math.max(0, finSettings.commission_percentage)) / 100;

  // ============================================================================
  // Daily KPIs
  // ============================================================================
  const dailyGross = useMemo(
    () => daySales.reduce((acc, s) => acc + s.amount, 0),
    [daySales]
  );
  const dailyExpensesTotal = useMemo(
    () => dayExpenses.reduce((acc, e) => acc + e.amount, 0),
    [dayExpenses]
  );
  const dailyNetProfit = useMemo(
    () => dailyGross * effectiveRate - dailyExpensesTotal,
    [dailyGross, effectiveRate, dailyExpensesTotal]
  );
  const dailyCount = daySales.length;
  const dailyAvgTicket = dailyCount > 0 ? dailyGross / dailyCount : 0;

  // ============================================================================
  // Monthly Closure & Comparison KPIs
  // ============================================================================
  const monthGross = useMemo(
    () => monthSales.reduce((acc, s) => acc + s.amount, 0),
    [monthSales]
  );
  const monthCommissionDeduction = useMemo(
    () => monthGross * (1 - effectiveRate),
    [monthGross, effectiveRate]
  );
  const monthExpensesTotal = useMemo(
    () => monthExpenses.reduce((acc, e) => acc + e.amount, 0),
    [monthExpenses]
  );
  const monthNetProfit = useMemo(
    () => monthGross * effectiveRate - monthExpensesTotal,
    [monthGross, effectiveRate, monthExpensesTotal]
  );

  const prevMonthGross = useMemo(
    () => prevMonthSales.reduce((acc, s) => acc + s.amount, 0),
    [prevMonthSales]
  );
  const prevMonthExpensesTotal = useMemo(
    () => prevMonthExpenses.reduce((acc, e) => acc + e.amount, 0),
    [prevMonthExpenses]
  );
  const prevMonthNetProfit = useMemo(
    () => prevMonthGross * effectiveRate - prevMonthExpensesTotal,
    [prevMonthGross, effectiveRate, prevMonthExpensesTotal]
  );

  const monthGrowthPct = useMemo(() => {
    if (prevMonthNetProfit <= 0) return monthNetProfit > 0 ? 100 : 0;
    return ((monthNetProfit - prevMonthNetProfit) / prevMonthNetProfit) * 100;
  }, [monthNetProfit, prevMonthNetProfit]);

  const isCurrentOngoingMonth =
    selectedYear === todayDate.getFullYear() && selectedMonth0 === todayDate.getMonth();
  const isPastClosedMonth =
    selectedYear < todayDate.getFullYear() ||
    (selectedYear === todayDate.getFullYear() && selectedMonth0 < todayDate.getMonth());

  const projectedMonthProfit = useMemo(() => {
    if (!isCurrentOngoingMonth) return monthNetProfit;
    const elapsedDays = Math.max(1, todayDate.getDate());
    const { daysInMonth } = getMonthRangeISO(selectedYear, selectedMonth0);
    return (monthNetProfit / elapsedDays) * daysInMonth;
  }, [isCurrentOngoingMonth, monthNetProfit, todayDate, selectedYear, selectedMonth0]);

  // ============================================================================
  // Recharts Data Series
  // ============================================================================
  const dailySeriesData = useMemo(() => {
    const { daysInMonth } = getMonthRangeISO(selectedYear, selectedMonth0);
    const mm = String(selectedMonth0 + 1).padStart(2, '0');
    const byDayGross: Record<string, number> = {};
    const byDayExp: Record<string, number> = {};

    for (const s of monthSales) {
      byDayGross[s.sale_date] = (byDayGross[s.sale_date] || 0) + s.amount;
    }
    for (const e of monthExpenses) {
      byDayExp[e.expense_date] = (byDayExp[e.expense_date] || 0) + e.amount;
    }

    const points = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const dd = String(d).padStart(2, '0');
      const iso = `${selectedYear}-${mm}-${dd}`;
      const gross = byDayGross[iso] || 0;
      const exp = byDayExp[iso] || 0;
      const net = Math.max(0, Number((gross * effectiveRate - exp).toFixed(2)));
      points.push({
        day: dd,
        bruto: Number(gross.toFixed(2)),
        lucro: net
      });
    }
    return points;
  }, [selectedYear, selectedMonth0, monthSales, monthExpenses, effectiveRate]);

  const paymentBreakdown = useMemo(() => {
    const totals: Record<PaymentMethod, { count: number; amount: number }> = {
      pix: { count: 0, amount: 0 },
      card: { count: 0, amount: 0 },
      cash: { count: 0, amount: 0 }
    };
    for (const s of monthSales) {
      const key = s.payment_method in totals ? s.payment_method : 'pix';
      totals[key].count += 1;
      totals[key].amount += s.amount;
    }
    const sum = Math.max(1, monthGross);
    return [
      {
        key: 'pix' as const,
        name: 'Pix',
        amount: totals.pix.amount,
        count: totals.pix.count,
        pct: Math.round((totals.pix.amount / sum) * 100),
        color: '#10B981'
      },
      {
        key: 'card' as const,
        name: 'Cartão',
        amount: totals.card.amount,
        count: totals.card.count,
        pct: Math.round((totals.card.amount / sum) * 100),
        color: '#2563EB'
      },
      {
        key: 'cash' as const,
        name: 'Dinheiro',
        amount: totals.cash.amount,
        count: totals.cash.count,
        pct: Math.round((totals.cash.amount / sum) * 100),
        color: '#E11D48'
      }
    ];
  }, [monthSales, monthGross]);

  const topServicesData = useMemo(() => {
    const map: Record<string, { name: string; count: number; revenue: number }> = {};
    for (const s of monthSales) {
      if (s.items_json && s.items_json.length > 0) {
        for (const item of s.items_json) {
          if (!map[item.name]) {
            map[item.name] = { name: item.name, count: 0, revenue: 0 };
          }
          map[item.name].count += 1;
          map[item.name].revenue += item.price;
        }
      } else {
        const key = s.items_summary || 'Atendimento';
        if (!map[key]) map[key] = { name: key, count: 0, revenue: 0 };
        map[key].count += 1;
        map[key].revenue += s.amount;
      }
    }
    return Object.values(map)
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);
  }, [monthSales]);

  // ============================================================================
  // Handlers
  // ============================================================================
  const shiftSelectedDay = (delta: number) => {
    const d = parseISODateLocal(selectedDay);
    d.setDate(d.getDate() + delta);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    setSelectedDay(`${y}-${m}-${day}`);
  };

  const shiftMonth = (delta: number) => {
    const d = new Date(selectedYear, selectedMonth0 + delta, 1);
    setSelectedYear(d.getFullYear());
    setSelectedMonth0(d.getMonth());
  };

  const handleSaveWalkIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingWalkIn) return;
    const numericAmount = Number(walkInPrice.replace(',', '.'));
    if (!walkInCustomName.trim()) {
      toast.error('Selecione ou informe o serviço/produto vendido.');
      return;
    }
    if (isNaN(numericAmount) || numericAmount <= 0 || numericAmount > 20000) {
      toast.error('Informe um valor válido entre R$ 0,01 e R$ 20.000,00.');
      return;
    }

    const reqKey =
      walkInIdempotencyKey ||
      (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : undefined);

    setSavingWalkIn(true);
    try {
      await createWalkInSale({
        barberId: barber.id,
        saleDate: selectedDay,
        clientName: walkInClientName.trim() || 'Cliente Avulso',
        itemsSummary: walkInCustomName.trim(),
        itemsJson: [
          {
            name: walkInCustomName.trim(),
            price: numericAmount,
            category: walkInType === 'product' ? 'product' : 'service'
          }
        ],
        amount: numericAmount,
        paymentMethod: walkInPayment,
        saleType: walkInType,
        idempotencyKey: reqKey
      });
      toast.success('Venda avulsa registrada no caixa do dia e no lucro mensal!');
      setWalkInModalOpen(false);
      setWalkInClientName('');
      setWalkInCustomName('');
      setWalkInPrice('');
      setWalkInIdempotencyKey('');
      await loadDashboardData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao registrar venda.');
    } finally {
      setSavingWalkIn(false);
    }
  };

  const handleDeleteManualSale = async (saleId: string) => {
    if (deletingSaleId) return;
    setDeletingSaleId(saleId);
    try {
      await deleteBarberSale(saleId);
      setConfirmDeleteSaleId(null);
      toast.success('Lançamento removido.');
      await loadDashboardData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao excluir venda.');
    } finally {
      setDeletingSaleId(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const pct = Number(draftCommPct.replace(',', '.'));
    const goal = Number(draftGoal.replace(',', '.'));
    if (draftGainMode === 'commission' && (isNaN(pct) || pct <= 0 || pct > 100)) {
      toast.error('Informe uma porcentagem de comissão válida (1 a 100%).');
      return;
    }
    if (isNaN(goal) || goal < 0 || goal > 500000) {
      toast.error('Informe uma meta mensal válida (entre R$ 0 e R$ 500.000).');
      return;
    }

    setSavingConfig(true);
    try {
      const updated = await upsertBarberFinancialSettings({
        barber_id: barber.id,
        gain_mode: draftGainMode,
        commission_percentage: draftGainMode === 'autonomous' ? 100 : pct,
        monthly_goal: goal
      });
      setFinSettings(updated);
      toast.success('Configuração de ganho atualizada!');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao salvar configuração.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingExpense) return;
    const val = Number(expAmount.replace(',', '.'));
    if (!expDesc.trim() || isNaN(val) || val <= 0 || val > 20000) {
      toast.error('Informe a descrição e um valor entre R$ 0,01 e R$ 20.000,00.');
      return;
    }

    setSavingExpense(true);
    try {
      await createBarberExpense({
        barberId: barber.id,
        expenseDate: expDate,
        description: expDesc.trim(),
        category: expCategory,
        amount: val
      });
      setExpDesc('');
      setExpAmount('');
      toast.success('Despesa lançada e descontada do lucro líquido!');
      await loadDashboardData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao salvar despesa.');
    } finally {
      setSavingExpense(false);
    }
  };

  const handleDeleteExpense = async (id: string) => {
    if (deletingExpenseId) return;
    setDeletingExpenseId(id);
    try {
      await deleteBarberExpense(id);
      setConfirmDeleteExpenseId(null);
      toast.success('Despesa removida.');
      await loadDashboardData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao remover despesa.');
    } finally {
      setDeletingExpenseId(null);
    }
  };

  // Monthly Closure Export Text & CSV
  const monthLabel = `${MONTH_NAMES_PT[selectedMonth0]} / ${selectedYear}`;
  const summaryText = [
    `📊 *Fechamento Mensal — Iris Barber*`,
    `💈 *Profissional:* ${barber.name} (${barber.instagram})`,
    `🗓️ *Período:* ${monthLabel}`,
    ``,
    `💰 *Faturamento Bruto:* ${formatCurrency(monthGross)}`,
    finSettings.gain_mode === 'commission'
      ? `🤝 *Modelo Comissão (${finSettings.commission_percentage}%):* -${formatCurrency(
          monthCommissionDeduction
        )}`
      : `⚡ *Modelo:* 100% Autônomo`,
    `🧾 *Despesas / Custos:* -${formatCurrency(monthExpensesTotal)}`,
    `✅ *LUCRO LÍQUIDO NO BOLSO:* ${formatCurrency(monthNetProfit)}`,
    ``,
    `✂️ *Total de Vendas/Atendimentos:* ${monthSales.length}`,
    `💳 *Pagamentos:* Pix ${formatCurrency(
      paymentBreakdown[0].amount
    )} | Cartão ${formatCurrency(paymentBreakdown[1].amount)} | Dinheiro ${formatCurrency(
      paymentBreakdown[2].amount
    )}`
  ].join('\n');

  const handleDownloadCSV = () => {
    const rows = [
      ['Data', 'Hora', 'Cliente', 'Servicos / Itens', 'Forma Pagamento', 'Tipo', 'Valor Bruto (R$)'],
      ...monthSales.map((s) => [
        s.sale_date,
        s.sale_time,
        `"${s.client_name.replace(/"/g, '""')}"`,
        `"${s.items_summary.replace(/"/g, '""')}"`,
        paymentMethodLabel(s.payment_method),
        s.sale_type === 'product' ? 'Produto' : s.sale_type === 'walk_in' ? 'Encaixe' : 'Agenda',
        s.amount.toFixed(2).replace('.', ',')
      ]),
      [],
      ['RESUMO DO MES', monthLabel],
      ['Faturamento Bruto', monthGross.toFixed(2).replace('.', ',')],
      ['Despesas do Mes', monthExpensesTotal.toFixed(2).replace('.', ',')],
      ['Lucro Liquido do Barbeiro', monthNetProfit.toFixed(2).replace('.', ',')]
    ];
    const csvContent = '\uFEFF' + rows.map((r) => r.join(';')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fechamento-iris-${barber.instagram.replace('@', '')}-${selectedYear}-${String(
      selectedMonth0 + 1
    ).padStart(2, '0')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Arquivo CSV baixado com sucesso!');
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-6"
    >
      {/* ==================================================================== */}
      {/* SEÇÃO 1: VENDAS DO DIA (CAIXA DIÁRIO)                                */}
      {/* ==================================================================== */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-xl font-bold uppercase tracking-wide text-zinc-900 dark:text-white">
              Caixa Diário
            </h2>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Vendas concluídas e encaixes do dia
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setWalkInType('walk_in');
              setWalkInCustomName(services[0]?.name || 'Corte Degradê / Social');
              setWalkInPrice(String(services[0]?.price || 35));
              setWalkInIdempotencyKey(
                typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : ''
              );
              setWalkInModalOpen(true);
            }}
            className="btn-crimson py-2.5 px-3.5 text-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Venda Avulsa / Encaixe</span>
          </button>
        </div>

        {/* Fast Day Selector */}
        <div className="glass-card rounded-2xl p-2.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => shiftSelectedDay(-1)}
            className="w-8 h-8 rounded-xl bg-black/[0.04] dark:bg-white/[0.06] flex items-center justify-center hover:opacity-80 transition"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-crimson" />
            <input
              type="date"
              value={selectedDay}
              onChange={(e) => e.target.value && setSelectedDay(e.target.value)}
              className="bg-transparent text-xs font-bold text-zinc-900 dark:text-white focus:outline-none cursor-pointer"
            />
            {selectedDay === todayIso ? (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald/15 text-emerald-600 dark:text-emerald-400">
                Hoje
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setSelectedDay(todayIso)}
                className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-crimson/15 text-crimson hover:underline"
              >
                Ir para Hoje
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => shiftSelectedDay(1)}
            className="w-8 h-8 rounded-xl bg-black/[0.04] dark:bg-white/[0.06] flex items-center justify-center hover:opacity-80 transition"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* 4 Daily KPI Cards */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="glass-card rounded-2xl p-3.5">
            <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 block">
              Total Vendido {selectedDay === todayIso ? 'Hoje' : 'no Dia'}
            </span>
            <span className="font-display text-xl font-bold text-zinc-900 dark:text-white tabular-nums mt-1 block">
              {formatCurrency(dailyGross)}
            </span>
          </div>

          <div className="glass-card rounded-2xl p-3.5 border-emerald/30 dark:border-emerald/30 relative overflow-hidden">
            <div className="absolute -right-6 -top-6 w-16 h-16 rounded-full bg-emerald/15 blur-xl pointer-events-none" />
            <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 block">
              Lucro Líquido {selectedDay === todayIso ? 'Hoje' : 'do Dia'}
            </span>
            <span className="font-display text-xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums mt-1 block">
              {formatCurrency(dailyNetProfit)}
            </span>
          </div>

          <div className="glass-card rounded-2xl p-3.5">
            <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 block">
              Vendas Concluídas
            </span>
            <span className="font-display text-xl font-bold text-zinc-900 dark:text-white tabular-nums mt-1 block">
              {dailyCount}
            </span>
          </div>

          <div className="glass-card rounded-2xl p-3.5">
            <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 block">
              Ticket Médio do Dia
            </span>
            <span className="font-display text-xl font-bold text-zinc-900 dark:text-white tabular-nums mt-1 block">
              {formatCurrency(dailyAvgTicket)}
            </span>
          </div>
        </div>

        {/* Detailed Sales List of the Selected Day */}
        <div className="glass-card rounded-3xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5">
              <Receipt className="w-3.5 h-3.5 text-emerald" />
              <span>Lançamentos de {formatDateShortBR(selectedDay)}</span>
            </h3>
            <span className="text-[11px] text-zinc-500 tabular-nums">{daySales.length} item(ns)</span>
          </div>

          {loading ? (
            <div className="py-6 flex justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-crimson" />
            </div>
          ) : daySales.length === 0 ? (
            <div className="py-6 text-center rounded-2xl bg-black/[0.03] dark:bg-white/[0.03] px-4">
              <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                Nenhuma venda registrada nesta data ainda.
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                Conclua um atendimento na Agenda ou registre uma venda avulsa acima.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {daySales.map((sale) => (
                <div
                  key={sale.id}
                  className="rounded-2xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.06] dark:border-white/[0.08] p-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-bold text-zinc-400 tabular-nums">
                        {sale.sale_time}
                      </span>
                      <p className="text-xs font-bold text-zinc-900 dark:text-white truncate">
                        {sale.client_name}
                      </p>
                      {sale.sale_type !== 'appointment' && (
                        <span className="px-1.5 py-0.5 rounded-md text-[9px] font-bold uppercase bg-cobalt/15 text-cobalt dark:text-blue-300">
                          {sale.sale_type === 'product' ? 'Produto' : 'Avulso'}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                      {sale.items_summary}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right">
                      <span className="font-display text-sm font-bold text-emerald-600 dark:text-emerald-400 tabular-nums block">
                        {formatCurrency(sale.amount)}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-zinc-500 dark:text-zinc-400">
                        {sale.payment_method === 'pix' && <QrCode className="w-2.5 h-2.5 text-emerald" />}
                        {sale.payment_method === 'card' && (
                          <CreditCard className="w-2.5 h-2.5 text-cobalt" />
                        )}
                        {sale.payment_method === 'cash' && (
                          <Banknote className="w-2.5 h-2.5 text-amber-500" />
                        )}
                        {paymentMethodLabel(sale.payment_method)}
                      </span>
                    </div>

                    {!sale.appointment_id && (
                      confirmDeleteSaleId === sale.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={deletingSaleId === sale.id}
                            onClick={() => handleDeleteManualSale(sale.id)}
                            className="px-2 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-bold disabled:opacity-50"
                          >
                            {deletingSaleId === sale.id ? '...' : 'Excluir'}
                          </button>
                          <button
                            type="button"
                            disabled={deletingSaleId === sale.id}
                            onClick={() => setConfirmDeleteSaleId(null)}
                            className="px-1.5 py-1 rounded-lg bg-black/[0.06] dark:bg-white/[0.1] text-[10px] font-semibold"
                          >
                            Não
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={deletingSaleId === sale.id}
                          onClick={() => setConfirmDeleteSaleId(sale.id)}
                          title="Excluir lançamento avulso"
                          className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-500 disabled:opacity-50 transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* ==================================================================== */}
      {/* SEÇÃO 2: FECHAMENTO & LUCRO MENSAL (INDIVIDUAL DO BARBEIRO)          */}
      {/* ==================================================================== */}
      <section className="space-y-3.5 pt-2 border-t border-black/10 dark:border-white/10">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-xl font-bold uppercase tracking-wide text-zinc-900 dark:text-white">
              Fechamento & Lucro Mensal
            </h2>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Controle financeiro individual isolado
            </p>
          </div>

          <button
            type="button"
            onClick={() => setConfigModalOpen(true)}
            className="btn-glass py-2 px-3 text-xs"
          >
            <Settings2 className="w-3.5 h-3.5 text-cobalt" />
            <span>Custos & Comissão</span>
          </button>
        </div>

        {/* Month / Year Selector */}
        <div className="glass-card rounded-2xl p-2.5 flex items-center justify-between">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            className="w-8 h-8 rounded-xl bg-black/[0.04] dark:bg-white/[0.06] flex items-center justify-center hover:opacity-80 transition"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="text-center">
            <span className="font-display text-base font-bold uppercase tracking-wide text-zinc-900 dark:text-white">
              {monthLabel}
            </span>
          </div>

          <button
            type="button"
            onClick={() => shiftMonth(1)}
            className="w-8 h-8 rounded-xl bg-black/[0.04] dark:bg-white/[0.06] flex items-center justify-center hover:opacity-80 transition"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Main Spotlight Card: "Meu Lucro Total no Mês" */}
        <div className="glass-card rounded-3xl p-5 border-emerald/35 dark:border-emerald/35 relative overflow-hidden">
          <div className="absolute -right-10 -top-10 w-40 h-40 rounded-full bg-emerald/15 blur-3xl pointer-events-none" />

          <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
            {isPastClosedMonth ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald/15 text-emerald-700 dark:text-emerald-300 border border-emerald/30">
                <Award className="w-3.5 h-3.5" />
                Fechamento Mensal Consolidado
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-cobalt/15 text-blue-700 dark:text-blue-300 border border-cobalt/30">
                <Sparkles className="w-3.5 h-3.5" />
                Projeção do Mês: {formatCurrency(projectedMonthProfit)}
              </span>
            )}

            <span
              className={`inline-flex items-center gap-0.5 px-2.5 py-1 rounded-full text-[11px] font-bold tabular-nums ${
                monthGrowthPct >= 0
                  ? 'bg-emerald/15 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
              }`}
            >
              {monthGrowthPct >= 0 ? (
                <ArrowUpRight className="w-3.5 h-3.5" />
              ) : (
                <ArrowDownRight className="w-3.5 h-3.5" />
              )}
              {monthGrowthPct >= 0 ? '+' : ''}
              {monthGrowthPct.toFixed(1)}% vs. mês passado
            </span>
          </div>

          <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            Meu Lucro Total no Mês (Líquido)
          </p>
          <p className="font-display text-3xl sm:text-4xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums mt-1">
            {formatCurrency(monthNetProfit)}
          </p>

          {/* Breakdown Grid */}
          <div className="mt-4 pt-4 border-t border-black/10 dark:border-white/10 grid grid-cols-3 gap-2 text-xs">
            <div>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">
                Faturamento Bruto
              </span>
              <span className="font-bold text-zinc-900 dark:text-white tabular-nums">
                {formatCurrency(monthGross)}
              </span>
            </div>

            <div>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">
                {finSettings.gain_mode === 'commission'
                  ? `Custos + Casa (${100 - finSettings.commission_percentage}%)`
                  : 'Despesas do Mês'}
              </span>
              <span className="font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                -{formatCurrency(monthCommissionDeduction + monthExpensesTotal)}
              </span>
            </div>

            <div>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">
                Atendimentos
              </span>
              <span className="font-bold text-zinc-900 dark:text-white tabular-nums">
                {monthSales.length} {monthSales.length === 1 ? 'venda' : 'vendas'}
              </span>
            </div>
          </div>

          {/* Goal Progress Bar */}
          {finSettings.monthly_goal > 0 && (
            <div className="mt-4">
              <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                <span>Meta mensal ({formatCurrency(finSettings.monthly_goal)})</span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {Math.min(100, Math.round((monthNetProfit / finSettings.monthly_goal) * 100))}%
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald to-teal-400 transition-all duration-500"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.max(3, (monthNetProfit / finSettings.monthly_goal) * 100)
                    )}%`
                  }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Recharts Chart 1: Daily Revenue & Net Profit AreaChart */}
        <div className="glass-card rounded-3xl p-4">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-900 dark:text-white flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-emerald" />
                <span>Evolução Dia a Dia ({MONTH_NAMES_PT[selectedMonth0]})</span>
              </h3>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Lucro líquido diário acumulado em R$
              </p>
            </div>
          </div>

          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dailySeriesData} margin={{ top: 8, right: 6, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="profitGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10B981" stopOpacity={0.42} />
                    <stop offset="95%" stopColor="#10B981" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke={isDark ? 'rgba(255,255,255,0.08)' : 'rgba(9,9,11,0.08)'}
                />
                <XAxis
                  dataKey="day"
                  tick={{ fontSize: 10, fill: isDark ? '#A1A1AA' : '#52525B' }}
                  tickLine={false}
                  axisLine={false}
                  interval={3}
                />
                <YAxis
                  tick={{ fontSize: 10, fill: isDark ? '#A1A1AA' : '#52525B' }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip
                  cursor={{
                    stroke: isDark ? 'rgba(255,255,255,0.22)' : 'rgba(9,9,11,0.18)',
                    strokeWidth: 1,
                    strokeDasharray: '4 4'
                  }}
                  content={<ChartTooltip variant="daily_profit" />}
                />
                <Area
                  type="monotone"
                  dataKey="lucro"
                  stroke="#10B981"
                  strokeWidth={2.5}
                  fill="url(#profitGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Recharts Chart 2: Payment Methods Distribution + Top Services */}
        <div className="grid grid-cols-1 gap-3.5">
          <div className="glass-card rounded-3xl p-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-900 dark:text-white mb-3 flex items-center gap-1.5">
              <Wallet className="w-4 h-4 text-cobalt" />
              <span>Distribuição por Forma de Pagamento</span>
            </h3>

            <div className="h-36 w-full mb-3">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={paymentBreakdown}
                  layout="vertical"
                  margin={{ top: 0, right: 16, left: 6, bottom: 0 }}
                >
                  <XAxis type="number" hide />
                  <YAxis
                    type="category"
                    dataKey="name"
                    tick={{ fontSize: 11, fill: isDark ? '#D4D4D8' : '#3F3F46', fontWeight: 600 }}
                    tickLine={false}
                    axisLine={false}
                    width={65}
                  />
                  <Tooltip
                    cursor={{
                      fill: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)',
                      radius: 8
                    }}
                    content={<ChartTooltip variant="payment_method" />}
                  />
                  <Bar dataKey="amount" radius={[0, 8, 8, 0]} barSize={18}>
                    {paymentBreakdown.map((entry) => (
                      <Cell key={entry.key} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              {paymentBreakdown.map((p) => (
                <div
                  key={p.key}
                  className="rounded-2xl bg-black/[0.03] dark:bg-white/[0.04] p-2.5 text-xs"
                >
                  <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 block">
                    {p.name} ({p.pct}%)
                  </span>
                  <span className="font-bold text-zinc-900 dark:text-white tabular-nums block mt-0.5">
                    {formatCurrency(p.amount)}
                  </span>
                  <span className="text-[10px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                    {p.count} {p.count === 1 ? 'venda' : 'vendas'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Top Services Sold */}
          <div className="glass-card rounded-3xl p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-900 dark:text-white">
              Top Serviços & Itens Mais Vendidos
            </h3>

            {topServicesData.length === 0 ? (
              <p className="text-xs text-zinc-500 py-3">Sem vendas registradas neste mês.</p>
            ) : (
              <div className="space-y-2.5">
                {topServicesData.map((svc, idx) => {
                  const maxRev = Math.max(1, topServicesData[0].revenue);
                  return (
                    <div key={svc.name} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-zinc-800 dark:text-zinc-200 truncate">
                          {idx + 1}. {svc.name}
                        </span>
                        <span className="font-bold text-zinc-900 dark:text-white tabular-nums shrink-0">
                          {svc.count}x • {formatCurrency(svc.revenue)}
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-crimson to-cobalt"
                          style={{ width: `${Math.max(8, (svc.revenue / maxRev) * 100)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Export / Share Monthly Summary Button */}
        <button
          type="button"
          onClick={() => setExportModalOpen(true)}
          className="btn-primary w-full py-3.5"
        >
          <Share2 className="w-4 h-4" />
          <span>Exportar / Compartilhar Resumo de {MONTH_NAMES_PT[selectedMonth0]}</span>
        </button>
      </section>

      {/* ==================================================================== */}
      {/* MODAL 1: REGISTRAR VENDA AVULSA / ENCAIXE                            */}
      {/* ==================================================================== */}
      <GlassModal
        open={walkInModalOpen}
        onClose={() => setWalkInModalOpen(false)}
        title="Registrar Venda Avulsa / Encaixe"
        onSubmit={handleSaveWalkIn}
        bodyClassName="space-y-4"
      >
        {/* Type Switch */}
        <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-black/[0.04] dark:bg-white/[0.06]">
          <button
            type="button"
            onClick={() => {
              setWalkInType('walk_in');
              if (services[0]) {
                setWalkInCustomName(services[0].name);
                setWalkInPrice(String(services[0].price));
              }
            }}
            className={`py-2 rounded-xl text-xs font-bold transition ${
              walkInType === 'walk_in'
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm'
                : 'text-zinc-500'
            }`}
          >
            Corte / Encaixe
          </button>
          <button
            type="button"
            onClick={() => {
              setWalkInType('product');
              setWalkInCustomName(QUICK_PRODUCTS[0].name);
              setWalkInPrice(String(QUICK_PRODUCTS[0].price));
            }}
            className={`py-2 rounded-xl text-xs font-bold transition ${
              walkInType === 'product'
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm'
                : 'text-zinc-500'
            }`}
          >
            Venda de Produto
          </button>
        </div>

        {/* Quick Select Chips */}
        <div>
          <label className="block text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 mb-1.5">
            Seleção Rápida:
          </label>
          <div className="flex flex-wrap gap-1.5">
            {(walkInType === 'walk_in'
              ? services.map((s) => ({ name: s.name, price: s.price }))
              : QUICK_PRODUCTS
            ).map((preset) => (
              <button
                key={preset.name}
                type="button"
                onClick={() => {
                  setWalkInCustomName(preset.name);
                  setWalkInPrice(String(preset.price));
                }}
                className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold border transition ${
                  walkInCustomName === preset.name
                    ? 'bg-crimson text-white border-crimson'
                    : 'bg-black/[0.03] dark:bg-white/[0.05] border-black/10 dark:border-white/10 text-zinc-700 dark:text-zinc-200'
                }`}
              >
                {preset.name} ({formatCurrency(preset.price)})
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold mb-1">Serviço ou Produto *</label>
            <input
              type="text"
              value={walkInCustomName}
              onChange={(e) => setWalkInCustomName(e.target.value)}
              placeholder="Ex: Corte Degradê"
              className="glass-input text-xs"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Valor (R$) *</label>
            <input
              type="number"
              step="0.50"
              min="1"
              value={walkInPrice}
              onChange={(e) => setWalkInPrice(e.target.value)}
              placeholder="35.00"
              className="glass-input text-xs tabular-nums"
              required
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1">
            Nome do Cliente (opcional)
          </label>
          <input
            type="text"
            value={walkInClientName}
            onChange={(e) => setWalkInClientName(e.target.value)}
            placeholder="Cliente Avulso"
            className="glass-input text-xs"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1.5">Forma de Pagamento *</label>
          <div className="grid grid-cols-3 gap-2">
            {(['pix', 'cash', 'card'] as PaymentMethod[]).map((pm) => (
              <button
                key={pm}
                type="button"
                onClick={() => setWalkInPayment(pm)}
                className={`py-2.5 rounded-xl text-xs font-bold border transition ${
                  walkInPayment === pm
                    ? 'bg-emerald text-white border-emerald shadow-sm'
                    : 'bg-black/[0.03] dark:bg-white/[0.05] border-black/10 dark:border-white/10'
                }`}
              >
                {paymentMethodLabel(pm)}
              </button>
            ))}
          </div>
        </div>

        <button type="submit" disabled={savingWalkIn} className="btn-emerald w-full py-3.5">
          {savingWalkIn ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <span>Confirmar e Somar no Caixa</span>
          )}
        </button>
      </GlassModal>

      {/* ==================================================================== */}
      {/* MODAL 2: CONFIGURAÇÃO DE LUCRO, COMISSÃO & DESPESAS DO MÊS           */}
      {/* ==================================================================== */}
      <GlassModal
        open={configModalOpen}
        onClose={() => setConfigModalOpen(false)}
        title="Modelo de Ganho & Despesas"
        bodyClassName="space-y-5"
      >
        {/* Gain Model Form */}
        <form onSubmit={handleSaveSettings} className="space-y-3">
          <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-200">
            Meu Modelo de Ganho na Barbearia
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setDraftGainMode('autonomous')}
              className={`py-2.5 px-3 rounded-xl text-xs font-bold border transition ${
                draftGainMode === 'autonomous'
                  ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 border-transparent'
                  : 'bg-black/[0.03] dark:bg-white/[0.05] border-black/10 dark:border-white/10'
              }`}
            >
              100% Autônomo
            </button>
            <button
              type="button"
              onClick={() => setDraftGainMode('commission')}
              className={`py-2.5 px-3 rounded-xl text-xs font-bold border transition ${
                draftGainMode === 'commission'
                  ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 border-transparent'
                  : 'bg-black/[0.03] dark:bg-white/[0.05] border-black/10 dark:border-white/10'
              }`}
            >
              % de Comissão
            </button>
          </div>

          {draftGainMode === 'commission' && (
            <div className="space-y-2">
              <label className="block text-xs font-semibold">
                Minha % que fica comigo (ex: 50%, 60%, 70%)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {['50', '60', '70', '80'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setDraftCommPct(preset)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                      draftCommPct === preset
                        ? 'bg-cobalt text-white border-cobalt'
                        : 'bg-black/[0.04] dark:bg-white/[0.06] border-transparent'
                    }`}
                  >
                    {preset}%
                  </button>
                ))}
                <input
                  type="number"
                  min="1"
                  max="100"
                  value={draftCommPct}
                  onChange={(e) => setDraftCommPct(e.target.value)}
                  className="glass-input py-1.5 px-3 text-xs w-20 tabular-nums"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold mb-1">
              Meta de Lucro Líquido Mensal (R$)
            </label>
            <input
              type="number"
              min="0"
              step="100"
              value={draftGoal}
              onChange={(e) => setDraftGoal(e.target.value)}
              className="glass-input text-xs py-2.5 tabular-nums"
            />
          </div>

          <button type="submit" disabled={savingConfig} className="btn-primary w-full py-2.5 text-xs">
            {savingConfig ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Salvar Modelo de Ganho'}
          </button>
        </form>

        {/* Monthly Expenses CRUD */}
        <div className="pt-4 border-t border-black/10 dark:border-white/10 space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-800 dark:text-zinc-200">
            Lançar Despesa / Custo ({monthLabel})
          </h4>

          <form onSubmit={handleAddExpense} className="space-y-2.5">
            <input
              type="text"
              value={expDesc}
              onChange={(e) => setExpDesc(e.target.value)}
              placeholder="Ex: Lâminas, pomada, aluguel de cadeira..."
              className="glass-input text-xs py-2.5"
              required
            />
            <div className="grid grid-cols-3 gap-2">
              <input
                type="number"
                step="0.50"
                min="1"
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                placeholder="R$ 0,00"
                className="glass-input text-xs py-2.5 tabular-nums"
                required
              />
              <select
                value={expCategory}
                onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
                className="glass-input text-xs py-2.5"
              >
                <option value="insumos">Insumos</option>
                <option value="produtos">Produtos</option>
                <option value="aluguel">Cadeira/Aluguel</option>
                <option value="equipamentos">Equipamentos</option>
                <option value="outros">Outros</option>
              </select>
              <input
                type="date"
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
                className="glass-input text-xs py-2.5"
              />
            </div>
            <button
              type="submit"
              disabled={savingExpense}
              className="btn-crimson w-full py-2.5 text-xs"
            >
              {savingExpense ? <Loader2 className="w-4 h-4 animate-spin" /> : '+ Lançar Despesa'}
            </button>
          </form>

          {/* Current Month Expenses List */}
          <div className="space-y-1.5">
            {monthExpenses.length === 0 ? (
              <p className="text-[11px] text-zinc-500 text-center py-2">
                Nenhuma despesa lançada em {monthLabel}.
              </p>
            ) : (
              monthExpenses.map((exp) => (
                <div
                  key={exp.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-black/[0.03] dark:bg-white/[0.04] px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-zinc-800 dark:text-zinc-200 truncate">
                      {exp.description}
                    </p>
                    <p className="text-[10px] text-zinc-500">
                      {formatDateFullBR(exp.expense_date)} • {exp.category}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-bold text-rose-500 tabular-nums">
                      -{formatCurrency(exp.amount)}
                    </span>
                    {confirmDeleteExpenseId === exp.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={deletingExpenseId === exp.id}
                          onClick={() => handleDeleteExpense(exp.id)}
                          className="px-2 py-0.5 rounded-lg bg-rose-600 text-white text-[10px] font-bold disabled:opacity-50"
                        >
                          {deletingExpenseId === exp.id ? '...' : 'Excluir'}
                        </button>
                        <button
                          type="button"
                          disabled={deletingExpenseId === exp.id}
                          onClick={() => setConfirmDeleteExpenseId(null)}
                          className="px-1.5 py-0.5 rounded-lg bg-black/[0.06] dark:bg-white/[0.1] text-[10px] font-semibold"
                        >
                          Não
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={deletingExpenseId === exp.id}
                        onClick={() => setConfirmDeleteExpenseId(exp.id)}
                        className="text-zinc-400 hover:text-rose-500 disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </GlassModal>

      {/* ==================================================================== */}
      {/* MODAL 3: EXPORTAR / COMPARTILHAR FECHAMENTO DO MÊS                   */}
      {/* ==================================================================== */}
      <GlassModal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        title={`Resumo de ${monthLabel}`}
        bodyClassName="space-y-4"
      >
        <pre className="rounded-2xl bg-black/[0.05] dark:bg-zinc-950/80 border border-black/10 dark:border-white/10 p-3.5 text-[11px] font-sans whitespace-pre-wrap text-zinc-700 dark:text-zinc-200">
          {summaryText}
        </pre>

        <div className="space-y-2">
          <a
            href={buildWhatsAppLink('', summaryText)}
            target="_blank"
            rel="noreferrer"
            className="btn-emerald w-full py-3 text-xs"
          >
            <MessageCircle className="w-4 h-4" />
            <span>Enviar Fechamento no WhatsApp</span>
          </a>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(summaryText);
                toast.success('Resumo copiado para a área de transferência!');
              }}
              className="btn-glass py-2.5 text-xs"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copiar Texto</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadCSV}
              className="btn-primary py-2.5 text-xs"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Baixar CSV</span>
            </button>
          </div>
        </div>
      </GlassModal>
    </motion.div>
  );
};
