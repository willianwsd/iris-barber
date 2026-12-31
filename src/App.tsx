import React, { useState } from 'react';
import { Toaster } from 'sonner';
import { BarberPortal } from './components/barber/BarberPortal';
import { ClientPortal } from './components/client/ClientPortal';
import { AmbientBackground } from './components/shared/AmbientBackground';
import { ThemeProvider, useTheme } from './context/ThemeContext';

const AppInner: React.FC = () => {
  const [portalMode, setPortalMode] = useState<'client' | 'barber'>('client');
  const { theme } = useTheme();

  return (
    <>
      <AmbientBackground />

      <Toaster
        theme={theme}
        position="top-center"
        richColors
        className="!z-[110]"
        style={{ zIndex: 110 }}
        toastOptions={{
          style: {
            borderRadius: '16px',
            backdropFilter: 'blur(16px)'
          }
        }}
      />

      {portalMode === 'client' ? (
        <ClientPortal onOpenBarberPortal={() => setPortalMode('barber')} />
      ) : (
        <BarberPortal onBackToClient={() => setPortalMode('client')} />
      )}
    </>
  );
};

export const App: React.FC = () => {
  return (
    <ThemeProvider>
      <AppInner />
    </ThemeProvider>
  );
};

export default App;
