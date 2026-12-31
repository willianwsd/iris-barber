import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';

let openModalCount = 0;

interface GlassModalProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  headerLeft?: React.ReactNode;
  panelClassName?: string;
  bodyClassName?: string;
  closeOnBackdrop?: boolean;
  onSubmit?: (e: React.FormEvent<HTMLFormElement>) => void;
  children: React.ReactNode;
}

export const GlassModal: React.FC<GlassModalProps> = ({
  open,
  onClose,
  title,
  subtitle,
  headerLeft,
  panelClassName = '',
  bodyClassName = '',
  closeOnBackdrop = true,
  onSubmit,
  children
}) => {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Lock page scroll strictly while `open === true` and always restore to '' when all modals close
  useEffect(() => {
    if (!open) return;

    openModalCount += 1;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      openModalCount = Math.max(0, openModalCount - 1);
      if (openModalCount === 0) {
        document.body.style.overflow = '';
        document.documentElement.style.overflow = '';
      }
    };
  }, [open]);

  if (typeof document === 'undefined') return null;

  const panelClasses = `relative w-full max-w-md max-h-[88dvh] flex flex-col overflow-hidden glass-card rounded-3xl shadow-2xl ${panelClassName}`;

  const innerContent = (
    <>
      {/* Fixed Header */}
      <div className="shrink-0 flex items-start justify-between gap-3 px-5 pt-5 pb-3.5 border-b border-black/[0.07] dark:border-white/[0.09]">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          {headerLeft}
          <div className="min-w-0 flex-1">
            {title && (
              <h3 className="font-display text-lg font-bold uppercase tracking-wide text-zinc-900 dark:text-white leading-snug">
                {title}
              </h3>
            )}
            {subtitle && (
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                {subtitle}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar modal"
          className="p-1.5 rounded-xl bg-black/[0.04] dark:bg-white/[0.06] text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Body with generous bottom padding */}
      <div
        className={`flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 pt-4 pb-6 ${bodyClassName}`}
      >
        {children}
      </div>
    </>
  );

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, pointerEvents: 'none' }}
          transition={{ duration: 0.2 }}
          onClick={(e) => {
            if (closeOnBackdrop && e.target === e.currentTarget) {
              onClose();
            }
          }}
          className="fixed inset-0 w-screen h-dvh z-[100] bg-black/65 backdrop-blur-md flex items-end sm:items-center justify-center p-4"
        >
          {onSubmit ? (
            <motion.form
              onSubmit={onSubmit}
              initial={{ opacity: 0, y: 24, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 18, scale: 0.97 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              className={panelClasses}
            >
              {innerContent}
            </motion.form>
          ) : (
            <motion.div
              initial={{ opacity: 0, y: 24, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 18, scale: 0.97 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              className={panelClasses}
            >
              {innerContent}
            </motion.div>
          )}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
