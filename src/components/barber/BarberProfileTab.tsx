import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Camera,
  Clock,
  Edit3,
  Instagram,
  Loader2,
  LogOut,
  Plus,
  Save,
  Scissors,
  Trash2
} from 'lucide-react';
import { toast } from 'sonner';
import { formatCurrency } from '../../lib/formatters';
import {
  createBarberService,
  deleteBarberService,
  fetchBarberServices,
  updateBarberProfile,
  updateBarberService,
  uploadBarberAvatarFile
} from '../../services/api';
import { Barber, ServiceItem } from '../../types/domain';
import { BarberAvatar } from '../shared/BarberAvatar';
import { GlassModal } from '../shared/GlassModal';

interface BarberProfileTabProps {
  barber: Barber;
  onBarberUpdated: (updated: Barber) => void;
  onSignOut: () => Promise<void>;
}

export const BarberProfileTab: React.FC<BarberProfileTabProps> = ({
  barber,
  onBarberUpdated,
  onSignOut
}) => {
  const [name, setName] = useState(barber.name);
  const [instagram, setInstagram] = useState(barber.instagram);
  const [specialty, setSpecialty] = useState(barber.specialty);
  const [bio, setBio] = useState(barber.bio);
  const [avatarPreview, setAvatarPreview] = useState<string>(barber.avatar_url);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Services CRUD state
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [loadingServices, setLoadingServices] = useState(true);
  const [serviceModalOpen, setServiceModalOpen] = useState(false);
  const [editingService, setEditingService] = useState<ServiceItem | null>(null);
  const [svcName, setSvcName] = useState('');
  const [svcDesc, setSvcDesc] = useState('');
  const [svcPrice, setSvcPrice] = useState('');
  const [svcDuration, setSvcDuration] = useState('30');
  const [savingService, setSavingService] = useState(false);
  const [confirmDeleteServiceId, setConfirmDeleteServiceId] = useState<string | null>(null);
  const [deletingServiceId, setDeletingServiceId] = useState<string | null>(null);

  const loadServices = useCallback(async () => {
    setLoadingServices(true);
    try {
      const list = await fetchBarberServices(barber.id, true);
      setServices(list);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao carregar tabela de serviços.');
    } finally {
      setLoadingServices(false);
    }
  }, [barber.id]);

  useEffect(() => {
    loadServices();
  }, [loadServices]);

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      toast.error('A imagem deve ter no máximo 5 MB.');
      return;
    }

    // Instant local preview while uploading directly to Supabase Storage bucket `barber-avatars`
    const localObjectUrl = URL.createObjectURL(file);
    setAvatarPreview(localObjectUrl);
    setUploadingAvatar(true);

    try {
      const publicUrl = await uploadBarberAvatarFile(barber.user_id, barber.id, file);
      setAvatarPreview(publicUrl);
      onBarberUpdated({ ...barber, avatar_url: publicUrl });
      toast.success('Foto enviada ao Supabase Storage e atualizada no perfil!');
    } catch (err) {
      setAvatarPreview(barber.avatar_url);
      toast.error(err instanceof Error ? err.message : 'Erro ao enviar foto.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      toast.error('Informe seu nome de exibição.');
      return;
    }

    setSavingProfile(true);
    try {
      const updated = await updateBarberProfile(barber.id, {
        name: name.trim(),
        instagram: instagram.trim(),
        specialty: specialty.trim(),
        bio: bio.trim()
      });
      onBarberUpdated(updated);
      toast.success('Perfil atualizado com sucesso!');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao atualizar perfil.');
    } finally {
      setSavingProfile(false);
    }
  };

  const openNewServiceModal = () => {
    setEditingService(null);
    setSvcName('');
    setSvcDesc('');
    setSvcPrice('35');
    setSvcDuration('30');
    setServiceModalOpen(true);
  };

  const openEditServiceModal = (svc: ServiceItem) => {
    setEditingService(svc);
    setSvcName(svc.name);
    setSvcDesc(svc.description);
    setSvcPrice(String(svc.price));
    setSvcDuration(String(svc.duration_minutes));
    setServiceModalOpen(true);
  };

  const handleSaveService = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericPrice = Number(svcPrice.replace(',', '.'));
    const numericDur = Number(svcDuration);

    if (svcName.trim().length < 2) {
      toast.error('Informe o nome do serviço.');
      return;
    }
    if (isNaN(numericPrice) || numericPrice < 0 || numericPrice > 5000) {
      toast.error('Informe um valor válido entre R$ 0,00 e R$ 5.000,00.');
      return;
    }
    if (isNaN(numericDur) || numericDur < 5 || numericDur > 360) {
      toast.error('A duração deve estar entre 5 e 360 minutos.');
      return;
    }

    setSavingService(true);
    try {
      if (editingService) {
        await updateBarberService(editingService.id, {
          name: svcName.trim(),
          description: svcDesc.trim(),
          price: numericPrice,
          duration_minutes: numericDur
        });
        toast.success('Serviço atualizado na sua tabela!');
      } else {
        await createBarberService({
          barberId: barber.id,
          name: svcName.trim(),
          description: svcDesc.trim(),
          price: numericPrice,
          durationMinutes: numericDur,
          sortOrder: services.length + 1
        });
        toast.success('Novo serviço adicionado à sua tabela!');
      }
      setServiceModalOpen(false);
      await loadServices();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao salvar serviço.');
    } finally {
      setSavingService(false);
    }
  };

  const handleToggleActive = async (svc: ServiceItem) => {
    try {
      await updateBarberService(svc.id, { is_active: !svc.is_active });
      setServices((prev) =>
        prev.map((item) =>
          item.id === svc.id ? { ...item, is_active: !svc.is_active } : item
        )
      );
      toast.success(
        !svc.is_active
          ? `${svc.name} ativado para os clientes!`
          : `${svc.name} ocultado temporariamente.`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao alterar status.');
    }
  };

  const handleDeleteService = async (svc: ServiceItem) => {
    if (deletingServiceId) return;
    setDeletingServiceId(svc.id);
    try {
      await deleteBarberService(svc.id);
      setServices((prev) => prev.filter((item) => item.id !== svc.id));
      setConfirmDeleteServiceId(null);
      toast.success(`Serviço "${svc.name}" excluído.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao excluir serviço.');
    } finally {
      setDeletingServiceId(null);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-5"
    >
      {/* Profile & Avatar Upload Card */}
      <form onSubmit={handleSaveProfile} className="glass-card rounded-3xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-xl font-bold uppercase tracking-wide text-zinc-900 dark:text-white">
              Meu Perfil Público
            </h2>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              {barber.email}
            </p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-rose-500/12 text-rose-600 dark:text-rose-400 border border-rose-500/25 hover:bg-rose-500/20 transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sair</span>
          </button>
        </div>

        {/* Avatar Preview + Direct Supabase Storage Upload */}
        <div className="flex items-center gap-4">
          <div className="relative">
            <BarberAvatar name={name} avatarUrl={avatarPreview} size="xl" activeRing />
            <button
              type="button"
              disabled={uploadingAvatar}
              onClick={() => fileInputRef.current?.click()}
              className="absolute -bottom-1.5 -right-1.5 w-8 h-8 rounded-xl bg-crimson text-white flex items-center justify-center shadow-lg hover:brightness-110 transition"
              title="Alterar foto de perfil"
            >
              {uploadingAvatar ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Camera className="w-4 h-4" />
              )}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              onChange={handleAvatarChange}
              className="hidden"
            />
          </div>

          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold text-zinc-900 dark:text-white">Foto de Perfil</p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
              Upload real no bucket <code className="text-crimson">barber-avatars</code> do Supabase
              Storage (JPG, PNG, WebP ou GIF até 5 MB).
            </p>
            <button
              type="button"
              disabled={uploadingAvatar}
              onClick={() => fileInputRef.current?.click()}
              className="mt-2 text-xs font-semibold text-crimson hover:underline"
            >
              {uploadingAvatar ? 'Enviando ao Storage...' : 'Escolher nova imagem'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold mb-1">Nome de Exibição</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="glass-input text-xs"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">@instagram</label>
            <div className="relative">
              <Instagram className="w-3.5 h-3.5 text-crimson absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={instagram}
                onChange={(e) => setInstagram(e.target.value)}
                className="glass-input pl-9 text-xs"
                required
              />
            </div>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1">Especialidade Principal</label>
          <input
            type="text"
            value={specialty}
            onChange={(e) => setSpecialty(e.target.value)}
            placeholder="Ex: Fade Navalhado & Visagismo"
            className="glass-input text-xs"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1">Bio Curta</label>
          <textarea
            rows={2}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="Fale um pouco sobre seu estilo de corte..."
            className="glass-input text-xs resize-none"
          />
        </div>

        <button type="submit" disabled={savingProfile} className="btn-primary w-full py-3 text-xs">
          {savingProfile ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <>
              <Save className="w-4 h-4" />
              <span>Salvar Alterações do Perfil</span>
            </>
          )}
        </button>
      </form>

      {/* Full Services & Price Table Manager (CRUD) */}
      <div className="glass-card rounded-3xl p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-lg font-bold uppercase tracking-wide text-zinc-900 dark:text-white flex items-center gap-1.5">
              <Scissors className="w-4 h-4 text-crimson" />
              <span>Minha Tabela de Preços</span>
            </h3>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Reflete em tempo real na tela de agendamento do cliente
            </p>
          </div>

          <button
            type="button"
            onClick={openNewServiceModal}
            className="btn-crimson py-2 px-3 text-xs"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Novo</span>
          </button>
        </div>

        {loadingServices ? (
          <div className="py-6 flex justify-center">
            <Loader2 className="w-5 h-5 animate-spin text-crimson" />
          </div>
        ) : services.length === 0 ? (
          <p className="text-xs text-zinc-500 text-center py-6">
            Nenhum serviço cadastrado. Clique em "+ Novo" para criar.
          </p>
        ) : (
          <div className="space-y-2.5">
            {services.map((svc) => (
              <div
                key={svc.id}
                className={`rounded-2xl border p-3.5 transition ${
                  svc.is_active
                    ? 'bg-black/[0.03] dark:bg-white/[0.04] border-black/10 dark:border-white/10'
                    : 'opacity-55 bg-black/[0.015] dark:bg-white/[0.02] border-dashed border-zinc-400/30'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-bold text-zinc-900 dark:text-white truncate">
                        {svc.name}
                      </p>
                      {!svc.is_active && (
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-zinc-500/20 text-zinc-500">
                          Oculto
                        </span>
                      )}
                    </div>
                    {svc.description && (
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 line-clamp-2">
                        {svc.description}
                      </p>
                    )}
                    <div className="mt-2 flex items-center gap-3 text-xs">
                      <span className="font-display font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {formatCurrency(svc.price)}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500 tabular-nums">
                        <Clock className="w-3 h-3" />
                        {svc.duration_minutes} min
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {/* Active Switch */}
                    <button
                      type="button"
                      role="switch"
                      aria-checked={svc.is_active}
                      onClick={() => handleToggleActive(svc)}
                      title={svc.is_active ? 'Desativar serviço' : 'Ativar serviço'}
                      className={`w-9 h-5 rounded-full p-0.5 transition-colors ${
                        svc.is_active ? 'bg-emerald' : 'bg-zinc-400 dark:bg-zinc-700'
                      }`}
                    >
                      <span
                        className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                          svc.is_active ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => openEditServiceModal(svc)}
                      className="p-1.5 rounded-xl bg-black/[0.04] dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-300 hover:text-cobalt transition"
                      title="Editar serviço"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>

                    {confirmDeleteServiceId === svc.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={deletingServiceId === svc.id}
                          onClick={() => handleDeleteService(svc)}
                          className="px-2 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-bold disabled:opacity-50"
                        >
                          {deletingServiceId === svc.id ? '...' : 'Excluir'}
                        </button>
                        <button
                          type="button"
                          disabled={deletingServiceId === svc.id}
                          onClick={() => setConfirmDeleteServiceId(null)}
                          className="px-1.5 py-1 rounded-lg bg-black/[0.06] dark:bg-white/[0.1] text-[10px] font-semibold"
                        >
                          Não
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={deletingServiceId === svc.id}
                        onClick={() => setConfirmDeleteServiceId(svc.id)}
                        className="p-1.5 rounded-xl bg-black/[0.04] dark:bg-white/[0.06] text-zinc-500 hover:text-rose-500 disabled:opacity-50 transition"
                        title="Excluir serviço"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add / Edit Service Modal */}
      <GlassModal
        open={serviceModalOpen}
        onClose={() => setServiceModalOpen(false)}
        title={editingService ? 'Editar Serviço' : 'Adicionar Serviço'}
        onSubmit={handleSaveService}
        bodyClassName="space-y-3.5"
      >
        <div>
          <label className="block text-xs font-semibold mb-1">Nome do Serviço *</label>
          <input
            type="text"
            value={svcName}
            onChange={(e) => setSvcName(e.target.value)}
            placeholder="Ex: Corte Degradê + Pigmentação"
            className="glass-input text-xs"
            required
          />
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1">Descrição Curta</label>
          <input
            type="text"
            value={svcDesc}
            onChange={(e) => setSvcDesc(e.target.value)}
            placeholder="Ex: Acabamento na navalha + lavagem..."
            className="glass-input text-xs"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold mb-1">Valor (R$) *</label>
            <input
              type="number"
              step="0.50"
              min="0"
              value={svcPrice}
              onChange={(e) => setSvcPrice(e.target.value)}
              className="glass-input text-xs tabular-nums"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Duração (minutos) *</label>
            <input
              type="number"
              step="5"
              min="5"
              max="360"
              value={svcDuration}
              onChange={(e) => setSvcDuration(e.target.value)}
              className="glass-input text-xs tabular-nums"
              required
            />
          </div>
        </div>

        <button type="submit" disabled={savingService} className="btn-crimson w-full py-3.5">
          {savingService ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <span>{editingService ? 'Salvar Alterações' : 'Criar Serviço'}</span>
          )}
        </button>
      </GlassModal>
    </motion.div>
  );
};
