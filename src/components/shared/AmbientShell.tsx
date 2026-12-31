import React from 'react';
import { Moon, ShieldCheck, Sun, UserCheck } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { SHOP_INFO } from '../../lib/formatters';
import { IrisLogoBadge } from './IrisLogoBadge';

interface AmbientShellProps {
  mode: 'client' | 'barber';
  onSwitchMode: () => void;
  wide?: boolean;
  children: React.ReactNode;
  bottomNav?: React.ReactNode;
}

export const AmbientShell: React.FC<AmbientShellProps> = ({
  mode,
  onSwitchMode,
  wide = false,
  children,
  bottomNav
}) => {
  const { theme, toggleTheme } = useTheme();

  return (
    <>
      <div className="relative z-10 min-h-dvh w-full bg-transparent text-zinc-900 dark:text-zinc-50 transition-colors duration-300">
        {/* Mobile-First App Container */}
        <div
          className={`mx-auto min-h-dvh flex flex-col px-3.5 sm:px-4 pt-safe ${
            wide ? 'max-w-[560px]' : 'max-w-[480px]'
          }`}
        >
          {/* Top Glass Header */}
          <header
            style={{ top: 'max(0.5rem, env(safe-area-inset-top))' }}
            className="sticky z-30 mb-4 glass-card rounded-2xl px-2.5 sm:px-3.5 py-2 sm:py-2.5 flex items-center justify-between gap-2"
          >
            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
              <IrisLogoBadge size="sm" className="sm:w-10 sm:h-10" />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-display font-bold text-[15px] sm:text-base tracking-wide uppercase text-zinc-900 dark:text-white leading-none whitespace-nowrap">
                    {SHOP_INFO.name}
                  </span>
                  {mode === 'barber' && (
                    <span className="px-1.5 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wider bg-crimson/15 text-crimson border border-crimson/25 shrink-0">
                      PRO
                    </span>
                  )}
                </div>
                <a
                  href={SHOP_INFO.instagramUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[11px] text-zinc-500 dark:text-zinc-400 hover:text-crimson dark:hover:text-white transition whitespace-nowrap block mt-0.5"
                >
                  {SHOP_INFO.instagram}
                </a>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onSwitchMode}
                className="inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 bg-black/[0.04] dark:bg-white/[0.07] border border-black/10 dark:border-white/12 text-zinc-700 dark:text-zinc-200 hover:bg-black/[0.08] dark:hover:bg-white/[0.13] transition"
              >
                {mode === 'client' ? (
                  <>
                    <ShieldCheck className="w-3.5 h-3.5 text-crimson shrink-0" />
                    <span>Área do Barbeiro</span>
                  </>
                ) : (
                  <>
                    <UserCheck className="w-3.5 h-3.5 text-cobalt shrink-0" />
                    <span>Área do Cliente</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'}
                title={theme === 'dark' ? 'Modo Claro' : 'Modo Escuro'}
                className="w-8 h-8 shrink-0 rounded-xl flex items-center justify-center bg-black/[0.04] dark:bg-white/[0.07] border border-black/10 dark:border-white/12 text-zinc-700 dark:text-zinc-200 hover:bg-black/[0.08] dark:hover:bg-white/[0.13] transition"
              >
                {theme === 'dark' ? (
                  <Sun className="w-4 h-4 text-amber-400" />
                ) : (
                  <Moon className="w-4 h-4 text-zinc-700" />
                )}
              </button>
            </div>
          </header>

          {/* Main Screen Content with generous bottom clearance */}
          <main
            className={`flex-1 flex flex-col ${
              bottomNav
                ? 'pb-[calc(7.5rem+env(safe-area-inset-bottom))]'
                : 'pb-[calc(2.5rem+env(safe-area-inset-bottom))]'
            }`}
          >
            {children}
          </main>
        </div>
      </div>

      {/* Fixed Mobile Bottom Navigation (z-40 at root level) with bottom theme gradient curtain */}
      {bottomNav && (
        <div className="fixed bottom-0 left-0 right-0 z-40 pointer-events-none">
          <div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#F4F4F7] via-[#F4F4F7]/95 to-transparent dark:from-[#09090B] dark:via-[#09090B]/95 dark:to-transparent"
          />
          <div className="relative px-3.5 sm:px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <div
              className={`mx-auto pointer-events-auto ${
                wide ? 'max-w-[560px]' : 'max-w-[480px]'
              }`}
            >
              {bottomNav}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
