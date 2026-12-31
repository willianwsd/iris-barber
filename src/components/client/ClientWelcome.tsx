import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Clock,
  Loader2,
  MapPin,
  Phone,
  Sparkles,
  User,
  UserCheck
} from 'lucide-react';
import { toast } from 'sonner';
import {
  formatPhoneBR,
  getShopStatusNow,
  SHOP_INFO,
  stripPhoneDigits
} from '../../lib/formatters';
import { identifyClient, lookupClientByPhone } from '../../services/api';
import { ClientSession } from '../../types/domain';
import { IrisLogoBadge } from '../shared/IrisLogoBadge';
import { PwaInstallBanner } from '../shared/PwaInstallBanner';

interface ClientWelcomeProps {
  onAuthenticated: (client: ClientSession) => void;
}

export const ClientWelcome: React.FC<ClientWelcomeProps> = ({ onAuthenticated }) => {
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [phoneExistsHint, setPhoneExistsHint] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const shopStatus = getShopStatusNow();
  const digits = stripPhoneDigits(phone);

  useEffect(() => {
    let cancelled = false;
    if (digits.length >= 10) {
      setLookingUp(true);
      const timer = setTimeout(async () => {
        try {
          const res = await lookupClientByPhone(digits);
          if (!cancelled) {
            setPhoneExistsHint(Boolean(res.exists));
          }
        } catch {
          if (!cancelled) setPhoneExistsHint(false);
        } finally {
          if (!cancelled) setLookingUp(false);
        }
      }, 240);
      return () => {
        cancelled = true;
        clearTimeout(timer);
      };
    } else {
      setPhoneExistsHint(false);
      setLookingUp(false);
    }
  }, [digits]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (digits.length < 10) {
      toast.error('Informe seu WhatsApp com DDD. Ex: (21) 99999-9999');
      return;
    }
    if (name.trim().length < 3) {
      toast.error('Informe seu nome e sobrenome.');
      return;
    }

    setSubmitting(true);
    try {
      const session = await identifyClient(name.trim(), phone);
      toast.success(
        session.is_returning
          ? `Que bom te ver de volta, ${session.name.split(' ')[0]}!`
          : `Bem-vindo à Iris Barber, ${session.name.split(' ')[0]}!`
      );
      onAuthenticated(session);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao identificar cliente.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickDemo = async (demoName: string, demoPhone: string) => {
    setName(demoName);
    setPhone(demoPhone);
    setSubmitting(true);
    try {
      const session = await identifyClient(demoName, demoPhone, { isDemoShortcut: true });
      toast.success(`Sessão carregada: ${session.name}`);
      onAuthenticated(session);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao carregar perfil.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className="flex-1 flex flex-col justify-between gap-5"
    >
      <div>
        <PwaInstallBanner />

        {/* Brand Hero Glass Card */}
        <div className="relative overflow-hidden glass-card rounded-3xl p-6 mb-4">
          <div className="absolute -right-10 -top-10 w-36 h-36 rounded-full bg-crimson/15 blur-2xl pointer-events-none" />
          <div className="absolute -left-10 -bottom-10 w-36 h-36 rounded-full bg-cobalt/15 blur-2xl pointer-events-none" />

          <div className="flex items-center justify-between gap-3 mb-4">
            <div className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 px-3 py-1.5 rounded-2xl text-[11px] font-semibold border bg-black/[0.03] dark:bg-white/[0.06] border-black/10 dark:border-white/12">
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

            <IrisLogoBadge size="lg" />
          </div>

          <h1 className="font-display text-3xl sm:text-4xl font-bold uppercase tracking-tight text-zinc-900 dark:text-white leading-[1.08]">
            {SHOP_INFO.slogan}
          </h1>

          <p className="mt-2.5 text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
            Agende seu corte em segundos com a equipe oficial da{' '}
            <strong className="text-zinc-900 dark:text-white">{SHOP_INFO.name}</strong> sem fila e
            sem burocracia.
          </p>

          <div className="mt-4 pt-4 border-t border-black/[0.07] dark:border-white/[0.09] space-y-2 text-xs text-zinc-600 dark:text-zinc-400">
            <a
              href={SHOP_INFO.mapsUrl}
              target="_blank"
              rel="noreferrer"
              className="flex items-start gap-2 hover:text-crimson dark:hover:text-white transition"
            >
              <MapPin className="w-3.5 h-3.5 text-crimson shrink-0 mt-0.5" />
              <span>{SHOP_INFO.address}</span>
            </a>
            <div className="flex items-center gap-2">
              <Clock className="w-3.5 h-3.5 text-cobalt shrink-0" />
              <span>{SHOP_INFO.scheduleText}</span>
            </div>
          </div>
        </div>

        {/* Quick Identification Form */}
        <form onSubmit={handleSubmit} className="glass-card rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-bold uppercase tracking-wide text-zinc-900 dark:text-white">
                Identificação Rápida
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Use seu WhatsApp para agendar ou consultar seus horários
              </p>
            </div>
            <Sparkles className="w-5 h-5 text-crimson shrink-0" />
          </div>

          <div>
            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
              Celular (WhatsApp)
            </label>
            <div className="relative">
              <Phone className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="tel"
                inputMode="numeric"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(formatPhoneBR(e.target.value))}
                placeholder="(21) 99999-9999"
                className="glass-input pl-10 tabular-nums"
                required
              />
              {lookingUp && (
                <Loader2 className="w-4 h-4 text-zinc-400 animate-spin absolute right-3.5 top-1/2 -translate-y-1/2" />
              )}
            </div>
            {phoneExistsHint && (
              <motion.p
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                className="mt-1.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400 flex items-center gap-1"
              >
                <UserCheck className="w-3.5 h-3.5" />
                WhatsApp identificado — informe seu nome para continuar com segurança.
              </motion.p>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
              Nome e Sobrenome
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Lucas Almeida"
                className="glass-input pl-10"
                required
              />
            </div>
          </div>

          <button type="submit" disabled={submitting} className="btn-crimson w-full py-3.5">
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Entrando...</span>
              </>
            ) : (
              <>
                <span>Continuar para Agendamento</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>
      </div>

      {/* Discreet Quick Test Profiles from Real Seeded Database */}
      <div className="glass-card-subtle rounded-2xl p-3.5">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-2">
          Acesso rápido para testar cenários reais do banco:
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleQuickDemo('Lucas Almeida', '(21) 99888-1122')}
            className="text-left p-2.5 rounded-xl bg-black/[0.03] dark:bg-white/[0.04] hover:bg-black/[0.07] dark:hover:bg-white/[0.09] border border-black/10 dark:border-white/10 transition"
          >
            <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-100">
              Lucas Almeida
            </p>
            <p className="text-[10px] text-zinc-500 dark:text-zinc-400">
              (21) 99888-1122 • Possui corte ativo (Trava)
            </p>
          </button>

          <button
            type="button"
            disabled={submitting}
            onClick={() => handleQuickDemo('Matheus Ribeiro', '(21) 99777-3344')}
            className="text-left p-2.5 rounded-xl bg-black/[0.03] dark:bg-white/[0.04] hover:bg-black/[0.07] dark:hover:bg-white/[0.09] border border-black/10 dark:border-white/10 transition"
          >
            <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-100">
              Matheus Ribeiro
            </p>
            <p className="text-[10px] text-zinc-500 dark:text-zinc-400">
              (21) 99777-3344 • Remarcação sugerida
            </p>
          </button>
        </div>
      </div>
    </motion.div>
  );
};
