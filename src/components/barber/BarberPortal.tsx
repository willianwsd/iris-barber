import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  CalendarDays,
  Loader2,
  LogOut,
  UserCog,
  Users
} from 'lucide-react';
import { toast } from 'sonner';
import { addDaysISO, getTodayISO } from '../../lib/formatters';
import { supabase } from '../../lib/supabase';
import {
  fetchBarberAppointmentsByRange,
  fetchBarberClientsRadar,
  fetchCurrentAuthenticatedBarber,
  signOutBarber,
  subscribeBarberRealtime
} from '../../services/api';
import { Appointment, Barber, ClientRadarItem } from '../../types/domain';
import { AmbientShell } from '../shared/AmbientShell';
import { BarberAvatar } from '../shared/BarberAvatar';
import { BarberAgendaTab } from './BarberAgendaTab';
import { BarberClientsTab } from './BarberClientsTab';
import { BarberDashboardTab } from './BarberDashboardTab';
import { BarberLogin } from './BarberLogin';
import { BarberProfileTab } from './BarberProfileTab';

interface BarberPortalProps {
  onBackToClient: () => void;
}

type BarberNavTab = 'dashboard' | 'agenda' | 'clients' | 'profile';

export const BarberPortal: React.FC<BarberPortalProps> = ({ onBackToClient }) => {
  const [barber, setBarber] = useState<Barber | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [tab, setTab] = useState<BarberNavTab>('dashboard');

  const [windowAppointments, setWindowAppointments] = useState<Appointment[]>([]);
  const [clientsRadar, setClientsRadar] = useState<ClientRadarItem[]>([]);
  const [loadingAgenda, setLoadingAgenda] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const hasHydratedRef = useRef(false);

  // A3: Verify real Auth session with getUser() + listen to onAuthStateChange
  useEffect(() => {
    let mounted = true;
    fetchCurrentAuthenticatedBarber()
      .then((b) => {
        if (mounted) setBarber(b);
      })
      .finally(() => {
        if (mounted) setCheckingAuth(false);
      });

    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange(async (event) => {
      if (!mounted) return;
      if (event === 'SIGNED_OUT') {
        setBarber(null);
        setWindowAppointments([]);
        setClientsRadar([]);
        setTab('dashboard');
        hasHydratedRef.current = false;
      } else if (event === 'TOKEN_REFRESHED') {
        const refreshedBarber = await fetchCurrentAuthenticatedBarber();
        if (mounted && refreshedBarber) {
          setBarber(refreshedBarber);
        }
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const refreshBarberData = useCallback(
    async (notifyDashboard = true) => {
      if (!barber) return;
      setLoadingAgenda(true);
      try {
        const today = getTodayISO();
        const startWindow = addDaysISO(today, -14);
        const endWindow = addDaysISO(today, 60);

        const [appts, radar] = await Promise.all([
          fetchBarberAppointmentsByRange(barber.id, startWindow, endWindow),
          fetchBarberClientsRadar()
        ]);

        setWindowAppointments(appts);
        setClientsRadar(radar);
        if (notifyDashboard) {
          setRefreshSignal((prev) => prev + 1);
        }
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : 'Erro ao sincronizar agenda e clientes.'
        );
      } finally {
        setLoadingAgenda(false);
      }
    },
    [barber]
  );

  // Initial load without triggering duplicate fetch in BarberDashboardTab (M1)
  useEffect(() => {
    if (barber) {
      hasHydratedRef.current = true;
      refreshBarberData(false);
    } else {
      hasHydratedRef.current = false;
      setWindowAppointments([]);
      setClientsRadar([]);
    }
  }, [barber, refreshBarberData]);

  // M1 + A3: Scoped Realtime per barber_id + visibilitychange / online reconnection
  useEffect(() => {
    if (!barber) return;
    const unsubscribe = subscribeBarberRealtime(barber.id, () => {
      refreshBarberData(true);
    });

    const handleResume = async () => {
      if (document.visibilityState !== 'visible' || navigator.onLine === false) return;
      const verified = await fetchCurrentAuthenticatedBarber();
      if (!verified) {
        setBarber(null);
        setWindowAppointments([]);
        setClientsRadar([]);
        toast.error('Sua sessão expirou em segundo plano. Faça login novamente.');
        return;
      }
      refreshBarberData(true);
    };

    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('online', handleResume);

    return () => {
      unsubscribe();
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('online', handleResume);
    };
  }, [barber, refreshBarberData]);

  const handleSignOut = async () => {
    try {
      await signOutBarber();
    } finally {
      setBarber(null);
      setWindowAppointments([]);
      setClientsRadar([]);
      setTab('dashboard');
      toast.success('Sessão de barbeiro encerrada.');
    }
  };

  const todayIso = getTodayISO();
  const upcomingConfirmedCount = windowAppointments.filter(
    (a) => a.status === 'confirmed' && a.appointment_date >= todayIso
  ).length;

  const bottomNav = barber ? (
    <nav className="glass-card rounded-2xl p-1.5 grid grid-cols-4 gap-1">
      <button
        type="button"
        onClick={() => setTab('dashboard')}
        className={`py-2 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition ${
          tab === 'dashboard'
            ? 'bg-emerald text-white shadow-sm shadow-emerald/25'
            : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
        }`}
      >
        <BarChart3 className="w-4 h-4" />
        <span>Financeiro</span>
      </button>

      <button
        type="button"
        onClick={() => setTab('agenda')}
        className={`relative py-2 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition ${
          tab === 'agenda'
            ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 shadow-sm'
            : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
        }`}
      >
        <CalendarDays className="w-4 h-4" />
        <span>Agenda</span>
        {upcomingConfirmedCount > 0 && (
          <span className="absolute top-1 right-2.5 px-1 min-w-[16px] h-4 rounded-full bg-crimson text-white text-[9px] flex items-center justify-center tabular-nums">
            {upcomingConfirmedCount}
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={() => setTab('clients')}
        className={`py-2 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition ${
          tab === 'clients'
            ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 shadow-sm'
            : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
        }`}
      >
        <Users className="w-4 h-4" />
        <span>Clientes</span>
      </button>

      <button
        type="button"
        onClick={() => setTab('profile')}
        className={`py-2 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition ${
          tab === 'profile'
            ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 shadow-sm'
            : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
        }`}
      >
        <UserCog className="w-4 h-4" />
        <span>Perfil & Preços</span>
      </button>
    </nav>
  ) : undefined;

  return (
    <AmbientShell mode="barber" wide onSwitchMode={onBackToClient} bottomNav={bottomNav}>
      {checkingAuth ? (
        <div className="flex-1 flex items-center justify-center py-20">
          <Loader2 className="w-6 h-6 animate-spin text-crimson" />
        </div>
      ) : !barber ? (
        <BarberLogin onLoggedIn={(b) => setBarber(b)} />
      ) : (
        <div className="space-y-4">
          {/* Logged-in Barber Identity Pill */}
          <div className="glass-card rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <BarberAvatar name={barber.name} avatarUrl={barber.avatar_url} size="sm" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-zinc-900 dark:text-white truncate">
                  {barber.name}
                </p>
                <p className="text-[11px] text-crimson font-medium truncate">{barber.instagram}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleSignOut}
              title="Sair da conta"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold bg-black/[0.04] dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-300 hover:text-crimson transition shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Trocar Barbeiro</span>
            </button>
          </div>

          {tab === 'dashboard' && (
            <BarberDashboardTab barber={barber} refreshSignal={refreshSignal} />
          )}
          {tab === 'agenda' && (
            <BarberAgendaTab
              barber={barber}
              windowAppointments={windowAppointments}
              clientsRadar={clientsRadar}
              loading={loadingAgenda}
              onRefreshAll={() => refreshBarberData(true)}
            />
          )}
          {tab === 'clients' && (
            <BarberClientsTab
              barber={barber}
              clientsRadar={clientsRadar}
              loading={loadingAgenda}
            />
          )}
          {tab === 'profile' && (
            <BarberProfileTab
              barber={barber}
              onBarberUpdated={(updated) => setBarber(updated)}
              onSignOut={handleSignOut}
            />
          )}
        </div>
      )}
    </AmbientShell>
  );
};
