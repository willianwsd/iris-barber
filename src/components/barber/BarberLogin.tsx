import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  ChevronDown,
  ChevronUp,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck
} from 'lucide-react';
import { toast } from 'sonner';
import { signInBarber } from '../../services/api';
import { Barber } from '../../types/domain';
import { IrisLogoBadge } from '../shared/IrisLogoBadge';

interface BarberLoginProps {
  onLoggedIn: (barber: Barber) => void;
}

const OFFICIAL_BARBER_ACCOUNTS = [
  { name: 'Davi Corga', handle: '@davizin_dvz', email: 'davizin_dvz@irisbarber.com' },
  { name: 'Xandy Barbosa', handle: '@xandy_barbosa22', email: 'xandy_barbosa22@irisbarber.com' },
  { name: 'Fabrício Policarpo', handle: '@desenhado_22', email: 'desenhado_22@irisbarber.com' },
  {
    name: 'Filipe Freitas',
    handle: '@filipefreitas_oficial',
    email: 'filipefreitas_oficial@irisbarber.com'
  },
  {
    name: 'Raphael Nascimento',
    handle: '@raphael.nascimento7',
    email: 'raphael.nascimento7@irisbarber.com'
  },
  { name: 'Davi Santos', handle: '@russinbarbeiro01', email: 'russinbarbeiro01@irisbarber.com' }
];

export const BarberLogin: React.FC<BarberLoginProps> = ({ onLoggedIn }) => {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [showHint, setShowHint] = useState(true);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim() || !password) {
      toast.error('Informe seu e-mail ou @instagram e sua senha.');
      return;
    }

    setLoading(true);
    try {
      const barber = await signInBarber(identifier, password);
      toast.success(`Bem-vindo ao seu painel, ${barber.name.split(' ')[0]}!`);
      onLoggedIn(barber);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha na autenticação.');
    } finally {
      setLoading(false);
    }
  };

  const handleQuickFill = (email: string) => {
    setIdentifier(email);
    setPassword('Iris@2026');
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-4"
    >
      <div className="glass-card rounded-3xl p-6 relative overflow-hidden">
        <div className="absolute -right-10 -top-10 w-36 h-36 rounded-full bg-crimson/15 blur-2xl pointer-events-none" />

        <div className="flex items-start justify-between gap-3 mb-3">
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold bg-crimson/12 text-crimson border border-crimson/25 mb-3">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Painel Individual • Isolamento RLS</span>
            </div>

            <h1 className="font-display text-2xl sm:text-3xl font-bold uppercase tracking-wide text-zinc-900 dark:text-white">
              Área do Barbeiro
            </h1>
          </div>

          <IrisLogoBadge size="lg" />
        </div>
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
          Acesse sua agenda exclusiva, caixa diário, fechamento de lucro mensal e tabela de preços.
        </p>

        <form onSubmit={handleLogin} className="mt-5 space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
              E-mail ou @usuário
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                autoComplete="username"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="Ex: davizin_dvz@irisbarber.com ou @davizin_dvz"
                className="glass-input pl-10"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
              Senha Individual
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="glass-input pl-10"
                required
              />
            </div>
          </div>

          <button type="submit" disabled={loading} className="btn-crimson w-full py-3.5 mt-2">
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Autenticando no Supabase...</span>
              </>
            ) : (
              <>
                <KeyRound className="w-4 h-4" />
                <span>Entrar no Meu Painel</span>
              </>
            )}
          </button>
        </form>
      </div>

      {/* Discreet Test Credentials Hint */}
      <div className="glass-card-subtle rounded-2xl p-4">
        <button
          type="button"
          onClick={() => setShowHint((prev) => !prev)}
          className="w-full flex items-center justify-between text-left"
        >
          <div>
            <p className="text-xs font-bold text-zinc-800 dark:text-zinc-200">
              Credenciais de Teste (Equipe Oficial Iris Barber)
            </p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Senha padrão Auth: <code className="font-bold text-crimson">Iris@2026</code> (toque
              para preencher)
            </p>
          </div>
          {showHint ? (
            <ChevronUp className="w-4 h-4 text-zinc-400" />
          ) : (
            <ChevronDown className="w-4 h-4 text-zinc-400" />
          )}
        </button>

        {showHint && (
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
            {OFFICIAL_BARBER_ACCOUNTS.map((acc) => (
              <button
                key={acc.email}
                type="button"
                onClick={() => handleQuickFill(acc.email)}
                className="text-left p-2.5 rounded-xl bg-black/[0.03] dark:bg-white/[0.04] hover:bg-black/[0.07] dark:hover:bg-white/[0.09] border border-black/10 dark:border-white/10 transition"
              >
                <p className="text-xs font-bold text-zinc-900 dark:text-white truncate">
                  {acc.name}
                </p>
                <p className="text-[11px] text-crimson font-medium truncate">{acc.handle}</p>
                <p className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate">{acc.email}</p>
              </button>
            ))}
          </div>
        )}
      </div>
    </motion.div>
  );
};
