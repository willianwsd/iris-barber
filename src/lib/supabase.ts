import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Variáveis VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY não configuradas no .env');
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    storageKey: 'iris-barber-auth-session'
  }
});

export function notifyClientAppointmentsSync() {
  try {
    const ch = supabase.channel('iris-client-sync');
    ch.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        ch.send({
          type: 'broadcast',
          event: 'appointments-changed',
          payload: { ts: Date.now() }
        }).finally(() => {
          setTimeout(() => {
            supabase.removeChannel(ch);
          }, 500);
        });
      }
    });
  } catch {
    // Non-blocking broadcast
  }
}

export function clearAllRealtimeChannels() {
  try {
    supabase.removeAllChannels();
  } catch {
    // Safe fallback
  }
}
