import React, { useCallback, useEffect, useState } from 'react';
import { CalendarPlus, History, Home } from 'lucide-react';
import { toast } from 'sonner';
import { fetchClientAppointments, subscribeClientRealtime } from '../../services/api';
import { Appointment, ClientSession } from '../../types/domain';
import { AmbientShell } from '../shared/AmbientShell';
import { ClientBookingWizard } from './ClientBookingWizard';
import { ClientHistory } from './ClientHistory';
import { ClientHub } from './ClientHub';
import { ClientWelcome } from './ClientWelcome';

const CLIENT_SESSION_KEY = 'iris-barber-client-session';

interface ClientPortalProps {
  onOpenBarberPortal: () => void;
}

export const ClientPortal: React.FC<ClientPortalProps> = ({ onOpenBarberPortal }) => {
  const [client, setClient] = useState<ClientSession | null>(() => {
    try {
      const raw = localStorage.getItem(CLIENT_SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<ClientSession>;
      // Discard legacy sessions that lack the invisible device token
      if (!parsed.id || !parsed.phone || !parsed.session_token) {
        localStorage.removeItem(CLIENT_SESSION_KEY);
        return null;
      }
      return parsed as ClientSession;
    } catch {
      return null;
    }
  });

  const [tab, setTab] = useState<'hub' | 'book' | 'history'>('hub');
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [loadingAppts, setLoadingAppts] = useState(false);

  const [rebookBarberId, setRebookBarberId] = useState<string | null>(null);
  const [rebookServiceIds, setRebookServiceIds] = useState<string[]>([]);

  const loadAppointments = useCallback(async () => {
    if (!client?.session_token) return;
    setLoadingAppts(true);
    try {
      const list = await fetchClientAppointments(client.id, client.phone, client.session_token);
      setAppointments(list);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao atualizar seus agendamentos.';
      if (msg.toLowerCase().includes('sessão de cliente inválida')) {
        setClient(null);
        toast.error('Sua sessão foi encerrada. Informe seu WhatsApp novamente.');
      } else {
        toast.error(msg);
      }
    } finally {
      setLoadingAppts(false);
    }
  }, [client]);

  useEffect(() => {
    if (client) {
      localStorage.setItem(CLIENT_SESSION_KEY, JSON.stringify(client));
      loadAppointments();
    } else {
      localStorage.removeItem(CLIENT_SESSION_KEY);
      setAppointments([]);
    }
  }, [client, loadAppointments]);

  // Scoped Realtime + background/reconnect recovery (A3 + M1)
  useEffect(() => {
    if (!client) return;
    const unsubscribe = subscribeClientRealtime(() => {
      loadAppointments();
    });

    const handleVisibilityOrOnline = () => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false) {
        loadAppointments();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrOnline);
    window.addEventListener('online', handleVisibilityOrOnline);

    return () => {
      unsubscribe();
      document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      window.removeEventListener('online', handleVisibilityOrOnline);
    };
  }, [client, loadAppointments]);

  const handleLogout = () => {
    setClient(null);
    setAppointments([]);
    setTab('hub');
  };

  const handleStartFreshBooking = () => {
    setRebookBarberId(null);
    setRebookServiceIds([]);
    setTab('book');
  };

  const handleRebook = (barberId: string, serviceIds: string[]) => {
    setRebookBarberId(barberId);
    setRebookServiceIds(serviceIds);
    setTab('book');
  };

  const pendingProposalsCount = appointments.filter(
    (a) => a.status === 'reschedule_suggested'
  ).length;

  const bottomNav = client ? (
    <nav className="glass-card rounded-2xl p-1.5 grid grid-cols-3 gap-1">
      <button
        type="button"
        onClick={() => setTab('hub')}
        className={`py-2 px-2 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${
          tab === 'hub'
            ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 shadow-sm'
            : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
        }`}
      >
        <Home className="w-4 h-4" />
        <span>Início</span>
      </button>

      <button
        type="button"
        onClick={handleStartFreshBooking}
        className={`py-2 px-2 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${
          tab === 'book'
            ? 'bg-gradient-to-r from-[#E11D48] to-[#BE123C] text-white shadow-sm'
            : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
        }`}
      >
        <CalendarPlus className="w-4 h-4" />
        <span>Agendar</span>
      </button>

      <button
        type="button"
        onClick={() => setTab('history')}
        className={`relative py-2 px-2 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${
          tab === 'history'
            ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 shadow-sm'
            : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
        }`}
      >
        <History className="w-4 h-4" />
        <span>Histórico</span>
        {pendingProposalsCount > 0 && (
          <span className="absolute top-1.5 right-5 w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
        )}
      </button>
    </nav>
  ) : undefined;

  return (
    <AmbientShell mode="client" onSwitchMode={onOpenBarberPortal} bottomNav={bottomNav}>
      {!client ? (
        <ClientWelcome
          onAuthenticated={(session) => {
            setClient(session);
            setTab('hub');
          }}
        />
      ) : tab === 'hub' ? (
        <ClientHub
          client={client}
          appointments={appointments}
          loading={loadingAppts}
          onStartBooking={handleStartFreshBooking}
          onOpenHistory={() => setTab('history')}
          onLogout={handleLogout}
          onRefresh={loadAppointments}
        />
      ) : tab === 'book' ? (
        <ClientBookingWizard
          client={client}
          clientAppointments={appointments}
          initialBarberId={rebookBarberId}
          initialServiceIds={rebookServiceIds}
          onBookedSuccess={loadAppointments}
          onGoToHistory={() => setTab('history')}
          onGoToHub={() => setTab('hub')}
        />
      ) : (
        <ClientHistory
          client={client}
          appointments={appointments}
          loading={loadingAppts}
          onRefresh={loadAppointments}
          onRebook={handleRebook}
          onStartNewBooking={handleStartFreshBooking}
        />
      )}
    </AmbientShell>
  );
};
