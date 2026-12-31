import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Instagram,
  Loader2,
  MapPin,
  MessageCircle,
  Sparkles,
  Trash2,
  UserPlus,
  Users
} from 'lucide-react';
import { toast } from 'sonner';
import {
  buildInstagramUrl,
  buildWhatsAppLink,
  formatCurrency,
  formatDateFullBR,
  formatDateShortBR,
  generateAvailableTimeSlots,
  getCurrentTimeMinutesBRT,
  getFirstAvailableBookingDate,
  getNextCalendarDays,
  getTodayISO,
  SHOP_INFO,
  timeToMinutes
} from '../../lib/formatters';
import {
  cancelClientAppointment,
  createClientAppointment,
  fetchActiveBarbers,
  fetchBarberBusySlots,
  fetchBarbersAvailabilityOverview,
  fetchBarberServices
} from '../../services/api';
import {
  Appointment,
  BarberAvailabilityOverview,
  BusySlot,
  ClientSession,
  DuplicateAppointmentInfo,
  PublicBarber,
  ServiceItem
} from '../../types/domain';
import { BarberAvatar } from '../shared/BarberAvatar';
import { GlassModal } from '../shared/GlassModal';
import { IrisLogoBadge } from '../shared/IrisLogoBadge';

interface ClientBookingWizardProps {
  client: ClientSession;
  clientAppointments: Appointment[];
  initialBarberId?: string | null;
  initialServiceIds?: string[];
  onBookedSuccess: () => Promise<void>;
  onGoToHistory: () => void;
  onGoToHub: () => void;
}

const RELATION_CHIPS = ['Filho', 'Irmão', 'Pai', 'Amigo', 'Sobrinho', 'Tio'];

export const ClientBookingWizard: React.FC<ClientBookingWizardProps> = ({
  client,
  clientAppointments,
  initialBarberId,
  initialServiceIds,
  onBookedSuccess,
  onGoToHistory,
  onGoToHub
}) => {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [barbers, setBarbers] = useState<PublicBarber[]>([]);
  const [availabilityMap, setAvailabilityMap] = useState<
    Record<string, BarberAvailabilityOverview>
  >({});
  const [loadingBarbers, setLoadingBarbers] = useState(true);

  const [selectedBarber, setSelectedBarber] = useState<PublicBarber | null>(null);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [loadingServices, setLoadingServices] = useState(false);
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([]);

  const calendarDays = useMemo(() => getNextCalendarDays(16), []);
  const [selectedDate, setSelectedDate] = useState<string>(() => getFirstAvailableBookingDate());
  const [busySlots, setBusySlots] = useState<BusySlot[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [selectedTime, setSelectedTime] = useState<string>('');

  const [forOther, setForOther] = useState(false);
  const [beneficiaryName, setBeneficiaryName] = useState('');
  const [beneficiaryRelation, setBeneficiaryRelation] = useState('');
  const beneficiaryInputRef = useRef<HTMLInputElement | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [duplicateConflict, setDuplicateConflict] = useState<DuplicateAppointmentInfo | null>(null);
  const [cancellingPrevious, setCancellingPrevious] = useState(false);
  const [confirmedTicket, setConfirmedTicket] = useState<Appointment | null>(null);

  // Load barbers & today/next-open availability
  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoadingBarbers(true);
      try {
        const targetOverviewDate = getFirstAvailableBookingDate();
        const [barbersList, overview] = await Promise.all([
          fetchActiveBarbers(),
          fetchBarbersAvailabilityOverview(targetOverviewDate)
        ]);
        if (!mounted) return;
        setBarbers(barbersList);
        setAvailabilityMap(overview);

        if (initialBarberId) {
          const found = barbersList.find((b) => b.id === initialBarberId);
          if (found) {
            setSelectedBarber(found);
            setStep(2);
          }
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Erro ao carregar barbeiros.');
      } finally {
        if (mounted) setLoadingBarbers(false);
      }
    };
    load();
    return () => {
      mounted = false;
    };
  }, [initialBarberId]);

  // Load services when barber changes
  useEffect(() => {
    if (!selectedBarber) return;
    let mounted = true;
    const loadSvc = async () => {
      setLoadingServices(true);
      try {
        const list = await fetchBarberServices(selectedBarber.id, false);
        if (!mounted) return;
        setServices(list);
        if (initialServiceIds && initialServiceIds.length > 0) {
          const validIds = list
            .filter((s) => initialServiceIds.includes(s.id))
            .map((s) => s.id);
          setSelectedServiceIds(validIds);
        } else {
          setSelectedServiceIds([]);
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Erro ao carregar serviços.');
      } finally {
        if (mounted) setLoadingServices(false);
      }
    };
    loadSvc();
    return () => {
      mounted = false;
    };
  }, [selectedBarber, initialServiceIds]);

  const selectedServices = useMemo(
    () => services.filter((s) => selectedServiceIds.includes(s.id)),
    [services, selectedServiceIds]
  );

  const totalPrice = useMemo(
    () => selectedServices.reduce((acc, s) => acc + s.price, 0),
    [selectedServices]
  );

  const totalDuration = useMemo(
    () => selectedServices.reduce((acc, s) => acc + s.duration_minutes, 0),
    [selectedServices]
  );

  // Load busy slots when on step 3
  useEffect(() => {
    if (step !== 3 || !selectedBarber || !selectedDate) return;
    let mounted = true;
    const loadBusy = async () => {
      setLoadingSlots(true);
      try {
        const slots = await fetchBarberBusySlots(selectedBarber.id, selectedDate);
        if (!mounted) return;
        setBusySlots(slots);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Erro ao verificar horários.');
      } finally {
        if (mounted) setLoadingSlots(false);
      }
    };
    loadBusy();
    return () => {
      mounted = false;
    };
  }, [step, selectedBarber, selectedDate]);

  const availableSlots = useMemo(
    () => generateAvailableTimeSlots(selectedDate, totalDuration || 30, busySlots),
    [selectedDate, totalDuration, busySlots]
  );

  useEffect(() => {
    if (selectedTime && !availableSlots.includes(selectedTime)) {
      setSelectedTime('');
    }
  }, [availableSlots, selectedTime]);

  // Proactive frontend anti-duplicity detection (also enforced in Supabase RPC & DB Trigger!)
  const findExistingActiveSelfAppointment = (): DuplicateAppointmentInfo | null => {
    const todayIso = getTodayISO();
    const nowMins = getCurrentTimeMinutesBRT();
    const active = clientAppointments.find(
      (a) =>
        !a.for_other &&
        a.status === 'confirmed' &&
        (a.appointment_date > todayIso ||
          (a.appointment_date === todayIso && timeToMinutes(a.end_time) > nowMins))
    );
    if (!active) return null;
    return {
      id: active.id,
      appointment_date: active.appointment_date,
      start_time: active.start_time,
      end_time: active.end_time,
      total_price: active.total_price,
      barber_name: active.barber?.name || 'Barbeiro Iris',
      barber_instagram: active.barber?.instagram || SHOP_INFO.instagram,
      services_summary: active.services.map((s) => s.service_name).join(' + ')
    };
  };

  const toggleService = (id: string) => {
    setSelectedServiceIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const executeBooking = async () => {
    if (!selectedBarber || selectedServiceIds.length === 0 || !selectedDate || !selectedTime) {
      toast.error('Selecione o barbeiro, serviço, data e horário.');
      return;
    }

    if (forOther && beneficiaryName.trim().length < 2) {
      toast.error('Informe o nome da pessoa para quem você está agendando.');
      beneficiaryInputRef.current?.focus();
      return;
    }

    // Frontend Anti-Duplicity Check before network call
    if (!forOther) {
      const localExisting = findExistingActiveSelfAppointment();
      if (localExisting) {
        setDuplicateConflict(localExisting);
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = await createClientAppointment({
        clientId: client.id,
        phone: client.phone,
        sessionToken: client.session_token,
        barberId: selectedBarber.id,
        serviceIds: selectedServiceIds,
        date: selectedDate,
        startTime: selectedTime,
        forOther,
        beneficiaryName: forOther ? beneficiaryName.trim() : undefined,
        beneficiaryRelation: forOther ? beneficiaryRelation.trim() : undefined
      });

      if (!res.ok) {
        if (res.code === 'DUPLICATE_SELF_APPOINTMENT' && 'existing_appointment' in res) {
          setDuplicateConflict(res.existing_appointment);
          return;
        }
        toast.error(res.message || 'Não foi possível agendar este horário.');
        // Refresh busy slots if slot conflict
        const freshSlots = await fetchBarberBusySlots(selectedBarber.id, selectedDate);
        setBusySlots(freshSlots);
        return;
      }

      setConfirmedTicket(res.appointment);
      setStep(4);
      await onBookedSuccess();
      toast.success('Horário agendado com sucesso!');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao confirmar agendamento.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelPreviousAndProceed = async () => {
    if (!duplicateConflict) return;
    setCancellingPrevious(true);
    try {
      await cancelClientAppointment(
        client.id,
        client.phone,
        client.session_token,
        duplicateConflict.id,
        'Substituído por novo agendamento pelo cliente'
      );
      await onBookedSuccess();
      setDuplicateConflict(null);
      toast.success('Agendamento anterior cancelado! Confirmando seu novo horário...');

      // Immediately confirm the new booking now that the previous one is cancelled
      if (selectedBarber && selectedTime) {
        setSubmitting(true);
        const res = await createClientAppointment({
          clientId: client.id,
          phone: client.phone,
          sessionToken: client.session_token,
          barberId: selectedBarber.id,
          serviceIds: selectedServiceIds,
          date: selectedDate,
          startTime: selectedTime,
          forOther: false
        });
        setSubmitting(false);
        if (res.ok) {
          setConfirmedTicket(res.appointment);
          setStep(4);
          await onBookedSuccess();
          toast.success('Novo horário agendado com sucesso!');
        } else {
          toast.error(res.message);
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao cancelar agendamento anterior.');
    } finally {
      setCancellingPrevious(false);
    }
  };

  const handleSwitchToOtherPerson = () => {
    setDuplicateConflict(null);
    setForOther(true);
    setTimeout(() => {
      beneficiaryInputRef.current?.focus();
    }, 120);
  };

  // ============================================================================
  // Step 4: Celebratory Confirmation Screen ("Horário Agendado!")
  // ============================================================================
  if (step === 4 && confirmedTicket) {
    const servicesText = confirmedTicket.services.map((s) => s.service_name).join(' + ');
    const beneficiaryText =
      confirmedTicket.for_other && confirmedTicket.beneficiary_name
        ? `${confirmedTicket.beneficiary_name}${
            confirmedTicket.beneficiary_relation ? ` (${confirmedTicket.beneficiary_relation})` : ''
          }`
        : `${client.name} (Para mim)`;

    const whatsappConfirmText = [
      `✂️ *Confirmação de Agendamento — ${SHOP_INFO.name}*`,
      ``,
      `👤 *Cliente:* ${client.name}`,
      confirmedTicket.for_other ? `👥 *Corte para:* ${beneficiaryText}` : null,
      `💈 *Barbeiro:* ${confirmedTicket.barber?.name} (${confirmedTicket.barber?.instagram})`,
      `📋 *Serviço(s):* ${servicesText}`,
      `📅 *Data:* ${formatDateFullBR(confirmedTicket.appointment_date)}`,
      `⏰ *Horário:* ${confirmedTicket.start_time}`,
      `💰 *Valor:* ${formatCurrency(confirmedTicket.total_price)}`,
      `📍 *Local:* ${SHOP_INFO.address}`
    ]
      .filter(Boolean)
      .join('\n');

    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.35 }}
        className="space-y-4"
      >
        <div className="glass-card rounded-3xl p-6 text-center relative overflow-hidden">
          <div className="absolute inset-x-0 -top-12 h-32 bg-gradient-to-b from-emerald/20 to-transparent pointer-events-none" />

          <motion.div
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', stiffness: 260, damping: 16, delay: 0.08 }}
            className="w-16 h-16 mx-auto rounded-3xl bg-gradient-to-br from-[#10B981] to-[#059669] text-white flex items-center justify-center shadow-lg shadow-emerald/30 mb-4"
          >
            <CheckCircle2 className="w-9 h-9" />
          </motion.div>

          <h1 className="font-display text-2xl sm:text-3xl font-bold uppercase tracking-wide text-zinc-900 dark:text-white">
            Horário Agendado!
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            Seu ticket digital na <strong>{SHOP_INFO.name}</strong> já está garantido.
          </p>

          {/* Digital Perforated Ticket */}
          <div className="mt-5 text-left rounded-2xl bg-black/[0.04] dark:bg-zinc-950/60 border border-black/10 dark:border-white/12 p-4 space-y-3 relative">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-black/[0.07] dark:border-white/[0.09]">
              <div className="flex items-center gap-2.5">
                <IrisLogoBadge size="sm" />
                <div>
                  <p className="font-display text-sm font-bold uppercase tracking-wide text-zinc-900 dark:text-white leading-none">
                    {SHOP_INFO.name}
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Ticket Digital Oficial • {SHOP_INFO.instagram}
                  </p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald/15 text-emerald-600 dark:text-emerald-400">
                Confirmado
              </span>
            </div>

            <div className="flex items-center gap-3 pb-3 border-b border-dashed border-black/15 dark:border-white/15">
              <BarberAvatar
                name={confirmedTicket.barber?.name || 'Barbeiro'}
                avatarUrl={confirmedTicket.barber?.avatar_url}
                size="md"
              />
              <div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">Profissional</p>
                <p className="text-sm font-bold text-zinc-900 dark:text-white">
                  {confirmedTicket.barber?.name}
                </p>
                <p className="text-[11px] text-crimson font-medium">
                  {confirmedTicket.barber?.instagram}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-zinc-500 dark:text-zinc-400 block">Data</span>
                <span className="font-bold text-zinc-900 dark:text-white capitalize">
                  {formatDateShortBR(confirmedTicket.appointment_date)} (
                  {formatDateFullBR(confirmedTicket.appointment_date)})
                </span>
              </div>
              <div>
                <span className="text-zinc-500 dark:text-zinc-400 block">Horário</span>
                <span className="font-bold text-zinc-900 dark:text-white tabular-nums">
                  {confirmedTicket.start_time} às {confirmedTicket.end_time}
                </span>
              </div>
              <div className="col-span-2">
                <span className="text-zinc-500 dark:text-zinc-400 block">Serviço(s)</span>
                <span className="font-bold text-zinc-900 dark:text-white">{servicesText}</span>
              </div>
              <div>
                <span className="text-zinc-500 dark:text-zinc-400 block">Beneficiário</span>
                <span className="font-bold text-zinc-900 dark:text-white">{beneficiaryText}</span>
              </div>
              <div>
                <span className="text-zinc-500 dark:text-zinc-400 block">Valor Total</span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400 text-sm tabular-nums">
                  {formatCurrency(confirmedTicket.total_price)}
                </span>
              </div>
            </div>

            <div className="pt-3 border-t border-dashed border-black/15 dark:border-white/15 flex items-start gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
              <MapPin className="w-3.5 h-3.5 text-crimson shrink-0 mt-0.5" />
              <span>{SHOP_INFO.address}</span>
            </div>
          </div>

          <div className="mt-5 space-y-2.5">
            <a
              href={buildWhatsAppLink('', whatsappConfirmText)}
              target="_blank"
              rel="noreferrer"
              className="btn-emerald w-full py-3.5"
            >
              <MessageCircle className="w-4 h-4" />
              <span>Enviar confirmação no WhatsApp</span>
            </a>

            <div className="grid grid-cols-2 gap-2.5">
              <button type="button" onClick={onGoToHistory} className="btn-glass py-3 text-xs">
                Ver meu Histórico
              </button>
              <button type="button" onClick={onGoToHub} className="btn-primary py-3 text-xs">
                Voltar ao Início
              </button>
            </div>
          </div>
        </div>
      </motion.div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Wizard Top Progress Bar */}
      <div className="glass-card rounded-2xl p-3.5 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            if (step === 1) onGoToHub();
            else setStep((prev) => (prev === 3 ? 2 : 1));
          }}
          className="w-8 h-8 rounded-xl bg-black/[0.04] dark:bg-white/[0.07] flex items-center justify-center text-zinc-700 dark:text-zinc-200 hover:opacity-80 transition shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>

        <div className="flex-1">
          <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 mb-1.5">
            <span>
              {step === 1 && 'Passo 1 de 3 • Escolha o Barbeiro'}
              {step === 2 && `Passo 2 de 3 • Serviços de ${selectedBarber?.name.split(' ')[0]}`}
              {step === 3 && 'Passo 3 de 3 • Data, Hora e Beneficiário'}
            </span>
            <span className="tabular-nums">{step}/3</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-crimson to-cobalt transition-all duration-300"
              style={{ width: `${(step / 3) * 100}%` }}
            />
          </div>
        </div>
      </div>

      {/* Step 1: Choose Barber */}
      {step === 1 && (
        <motion.div
          key="step1"
          initial={{ opacity: 0, x: 14 }}
          animate={{ opacity: 1, x: 0 }}
          className="space-y-3"
        >
          {loadingBarbers ? (
            <div className="space-y-3">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="glass-card rounded-3xl p-4 h-24 animate-pulse" />
              ))}
            </div>
          ) : (
            barbers.map((barber) => {
              const ov = availabilityMap[barber.id];
              const isDayBlocked = ov?.is_full_day_blocked;
              const minPrice = ov?.min_price ?? 35;

              return (
                <div
                  key={barber.id}
                  onClick={() => {
                    setSelectedBarber(barber);
                    setStep(2);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      setSelectedBarber(barber);
                      setStep(2);
                    }
                  }}
                  className="group glass-card rounded-3xl p-4 cursor-pointer hover:border-crimson/45 transition-all active:scale-[0.99]"
                >
                  <div className="flex items-center gap-3.5">
                    <BarberAvatar name={barber.name} avatarUrl={barber.avatar_url} size="lg" />

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-display text-lg font-bold uppercase tracking-wide text-zinc-900 dark:text-white truncate">
                          {barber.name}
                        </h3>
                        <ArrowRight className="w-4 h-4 text-zinc-400 group-hover:text-crimson group-hover:translate-x-0.5 transition shrink-0" />
                      </div>

                      <a
                        href={buildInstagramUrl(barber.instagram)}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 text-xs font-medium text-crimson hover:underline"
                      >
                        <Instagram className="w-3 h-3" />
                        <span>{barber.instagram}</span>
                      </a>

                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 line-clamp-1 mt-0.5">
                        {barber.specialty || barber.bio}
                      </p>

                      <div className="mt-2.5 flex items-center flex-wrap gap-2">
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-black/[0.04] dark:bg-white/[0.07] text-zinc-700 dark:text-zinc-200 tabular-nums">
                          A partir de {formatCurrency(minPrice)}
                        </span>

                        {isDayBlocked ? (
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300">
                            Agenda próxima data livre
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald/15 text-emerald-700 dark:text-emerald-300">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald" />
                            Horários disponíveis
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </motion.div>
      )}

      {/* Step 2: Select 1 or More Services */}
      {step === 2 && selectedBarber && (
        <motion.div
          key="step2"
          initial={{ opacity: 0, x: 14 }}
          animate={{ opacity: 1, x: 0 }}
          className="space-y-3"
        >
          {/* Selected Barber Mini Banner */}
          <div className="glass-card-subtle rounded-2xl p-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <BarberAvatar
                name={selectedBarber.name}
                avatarUrl={selectedBarber.avatar_url}
                size="sm"
              />
              <div>
                <p className="text-xs font-bold text-zinc-900 dark:text-white">
                  {selectedBarber.name}
                </p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Selecione 1 ou mais serviços abaixo
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="text-xs font-semibold text-crimson hover:underline"
            >
              Trocar
            </button>
          </div>

          {loadingServices ? (
            <div className="space-y-2.5">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="glass-card rounded-2xl p-4 h-20 animate-pulse" />
              ))}
            </div>
          ) : services.length === 0 ? (
            <div className="glass-card rounded-3xl p-8 text-center text-sm text-zinc-500">
              Nenhum serviço ativo cadastrado para este barbeiro no momento.
            </div>
          ) : (
            <div className="space-y-2.5">
              {services.map((svc) => {
                const isSelected = selectedServiceIds.includes(svc.id);
                return (
                  <button
                    key={svc.id}
                    type="button"
                    onClick={() => toggleService(svc.id)}
                    className={`w-full text-left glass-card rounded-2xl p-4 transition-all active:scale-[0.99] ${
                      isSelected
                        ? 'border-crimson ring-2 ring-crimson/30 bg-crimson/[0.06] dark:bg-crimson/[0.11]'
                        : 'hover:border-black/20 dark:hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div
                          className={`mt-0.5 w-5 h-5 rounded-lg border flex items-center justify-center shrink-0 transition ${
                            isSelected
                              ? 'bg-crimson border-crimson text-white'
                              : 'border-zinc-400/50 dark:border-white/25'
                          }`}
                        >
                          {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        </div>
                        <div>
                          <p className="text-sm font-bold text-zinc-900 dark:text-white">
                            {svc.name}
                          </p>
                          {svc.description && (
                            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                              {svc.description}
                            </p>
                          )}
                          <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                            <Clock className="w-3 h-3" />
                            {svc.duration_minutes} min
                          </span>
                        </div>
                      </div>

                      <span className="font-display text-base font-bold text-zinc-900 dark:text-white tabular-nums shrink-0">
                        {formatCurrency(svc.price)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Sticky Service Summary & Next Step CTA */}
          {selectedServiceIds.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="glass-card rounded-3xl p-4 border-crimson/35 flex items-center justify-between gap-3"
            >
              <div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  {selectedServiceIds.length} serviço(s) • {totalDuration} min
                </p>
                <p className="font-display text-xl font-bold text-zinc-900 dark:text-white tabular-nums">
                  {formatCurrency(totalPrice)}
                </p>
              </div>
              <button type="button" onClick={() => setStep(3)} className="btn-crimson px-5 py-3">
                <span>Escolher Horário</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </motion.div>
          )}
        </motion.div>
      )}

      {/* Step 3: Date, Time & "Para quem é o corte?" */}
      {step === 3 && selectedBarber && (
        <motion.div
          key="step3"
          initial={{ opacity: 0, x: 14 }}
          animate={{ opacity: 1, x: 0 }}
          className="space-y-4"
        >
          {/* Horizontal Calendar */}
          <div className="glass-card rounded-3xl p-4">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-crimson" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-900 dark:text-white">
                  Escolha o Dia
                </h3>
              </div>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Segundas fechado
              </span>
            </div>

            <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
              {calendarDays.map((day) => {
                const isSelected = selectedDate === day.iso;
                return (
                  <button
                    key={day.iso}
                    type="button"
                    disabled={day.isMonday}
                    onClick={() => setSelectedDate(day.iso)}
                    className={`shrink-0 w-16 rounded-2xl py-2.5 px-2 text-center border transition-all ${
                      day.isMonday
                        ? 'opacity-40 cursor-not-allowed bg-black/[0.02] dark:bg-white/[0.02] border-transparent'
                        : isSelected
                          ? 'bg-gradient-to-b from-[#E11D48] to-[#BE123C] text-white border-crimson shadow-md shadow-crimson/25'
                          : 'bg-black/[0.03] dark:bg-white/[0.05] border-black/10 dark:border-white/10 hover:border-crimson/40'
                    }`}
                  >
                    <span
                      className={`block text-[10px] font-semibold uppercase ${
                        isSelected ? 'text-white/90' : 'text-zinc-500 dark:text-zinc-400'
                      }`}
                    >
                      {day.isToday ? 'Hoje' : day.weekdayShort}
                    </span>
                    <span className="block font-display text-lg font-bold tabular-nums leading-tight mt-0.5">
                      {day.dayNum}
                    </span>
                    <span
                      className={`block text-[10px] capitalize ${
                        isSelected ? 'text-white/80' : 'text-zinc-400'
                      }`}
                    >
                      {day.isMonday ? 'Fechado' : day.monthShort}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Time Slots Grid */}
          <div className="glass-card rounded-3xl p-4">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-cobalt" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-900 dark:text-white">
                  Horários Livres
                </h3>
              </div>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                Duração: {totalDuration} min
              </span>
            </div>

            {loadingSlots ? (
              <div className="py-8 flex items-center justify-center gap-2 text-xs text-zinc-500">
                <Loader2 className="w-4 h-4 animate-spin text-crimson" />
                <span>Consultando agenda em tempo real...</span>
              </div>
            ) : availableSlots.length === 0 ? (
              <div className="py-6 text-center rounded-2xl bg-black/[0.03] dark:bg-white/[0.03] px-4">
                <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  Nenhum horário livre para {totalDuration} min nesta data.
                </p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                  Selecione outro dia no calendário acima.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-4 sm:grid-cols-5 gap-2">
                {availableSlots.map((slot) => {
                  const active = selectedTime === slot;
                  return (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => setSelectedTime(slot)}
                      className={`py-2.5 rounded-xl text-xs font-bold tabular-nums border transition-all ${
                        active
                          ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 border-zinc-900 dark:border-white shadow-md'
                          : 'bg-black/[0.03] dark:bg-white/[0.05] border-black/10 dark:border-white/10 text-zinc-800 dark:text-zinc-200 hover:border-cobalt/50'
                      }`}
                    >
                      {slot}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Switch: "Agendar para outra pessoa?" */}
          <div className="glass-card rounded-3xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-cobalt/12 text-cobalt dark:text-blue-400 flex items-center justify-center shrink-0">
                  <Users className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-xs font-bold text-zinc-900 dark:text-white">
                    Agendar para outra pessoa?
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Filho, irmão, pai, amigo ou familiar
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={forOther}
                onClick={() => setForOther((prev) => !prev)}
                className={`relative w-12 h-7 rounded-full transition-colors p-1 ${
                  forOther ? 'bg-cobalt' : 'bg-zinc-300 dark:bg-zinc-700'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    forOther ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <AnimatePresence>
              {forOther && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="pt-2 border-t border-black/[0.07] dark:border-white/[0.09] space-y-3 overflow-hidden"
                >
                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                      Nome de quem vai cortar *
                    </label>
                    <input
                      ref={beneficiaryInputRef}
                      type="text"
                      value={beneficiaryName}
                      onChange={(e) => setBeneficiaryName(e.target.value)}
                      placeholder="Ex: Miguel Almeida"
                      className="glass-input"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      Parentesco / Relação (opcional)
                    </label>
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {RELATION_CHIPS.map((chip) => (
                        <button
                          key={chip}
                          type="button"
                          onClick={() =>
                            setBeneficiaryRelation((curr) => (curr === chip ? '' : chip))
                          }
                          className={`px-2.5 py-1 rounded-xl text-xs font-medium border transition ${
                            beneficiaryRelation === chip
                              ? 'bg-cobalt text-white border-cobalt'
                              : 'bg-black/[0.03] dark:bg-white/[0.05] border-black/10 dark:border-white/12 text-zinc-600 dark:text-zinc-300'
                          }`}
                        >
                          {chip}
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={beneficiaryRelation}
                      onChange={(e) => setBeneficiaryRelation(e.target.value)}
                      placeholder="Ou digite a relação (ex: Primo)"
                      className="glass-input text-xs py-2.5"
                    />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Final Review & Confirm Button */}
          <div className="glass-card rounded-3xl p-4 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-zinc-500 dark:text-zinc-400">
                {selectedServices.map((s) => s.name).join(' + ')}
              </span>
              <span className="font-display text-lg font-bold text-zinc-900 dark:text-white tabular-nums">
                {formatCurrency(totalPrice)}
              </span>
            </div>

            <button
              type="button"
              disabled={!selectedTime || submitting}
              onClick={executeBooking}
              className="btn-crimson w-full py-3.5"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Confirmando horário...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>
                    {selectedTime
                      ? `Confirmar Agendamento • ${selectedTime}`
                      : 'Selecione um horário livre'}
                  </span>
                </>
              )}
            </button>
          </div>
        </motion.div>
      )}

      {/* Critical Rule 4: Anti-Duplicity Glassmorphism Modal */}
      <GlassModal
        open={Boolean(duplicateConflict)}
        onClose={() => setDuplicateConflict(null)}
        title="Você já tem um horário ativo!"
        subtitle="Para evitar horários duplicados na agenda, só é permitido manter 1 agendamento ativo próprio por vez."
        headerLeft={
          <div className="w-10 h-10 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-500 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
        }
        panelClassName="border-amber-500/35"
        bodyClassName="space-y-4"
      >
        {duplicateConflict && (
          <>
            {/* Current Active Appointment Summary */}
            <div className="rounded-2xl bg-black/[0.05] dark:bg-zinc-950/75 border border-black/10 dark:border-white/12 p-3.5 space-y-1.5 text-xs">
              <p className="text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                Seu agendamento atual confirmado
              </p>
              <p className="font-bold text-sm text-zinc-900 dark:text-white">
                {duplicateConflict.services_summary || 'Corte agendado'}
              </p>
              <p className="text-zinc-600 dark:text-zinc-300">
                Barbeiro: <strong>{duplicateConflict.barber_name}</strong> (
                {duplicateConflict.barber_instagram})
              </p>
              <div className="flex items-center justify-between pt-1 text-zinc-700 dark:text-zinc-200 font-semibold tabular-nums">
                <span className="capitalize">
                  {formatDateShortBR(duplicateConflict.appointment_date)} •{' '}
                  {duplicateConflict.start_time}
                </span>
                <span>{formatCurrency(duplicateConflict.total_price)}</span>
              </div>
            </div>

            {/* 3 Required Resolution Options */}
            <div className="space-y-2">
              <button
                type="button"
                onClick={handleSwitchToOtherPerson}
                className="btn-primary w-full py-3 text-xs"
              >
                <UserPlus className="w-4 h-4" />
                <span>Marcar este horário para outra pessoa</span>
              </button>

              <button
                type="button"
                disabled={cancellingPrevious}
                onClick={handleCancelPreviousAndProceed}
                className="btn-crimson w-full py-3 text-xs"
              >
                {cancellingPrevious ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <Trash2 className="w-4 h-4" />
                    <span>Cancelar o anterior e agendar este</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setDuplicateConflict(null);
                  onGoToHistory();
                }}
                className="btn-glass w-full py-2.5 text-xs"
              >
                Ver meu agendamento atual
              </button>

              <button
                type="button"
                onClick={() => setDuplicateConflict(null)}
                className="w-full py-1.5 text-[11px] font-medium text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 transition"
              >
                Fechar alerta
              </button>
            </div>
          </>
        )}
      </GlassModal>
    </div>
  );
};
