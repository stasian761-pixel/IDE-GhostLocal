import {
  CheckCircle2,
  KeyRound,
  Lock,
  Play,
  Plus,
  Server,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { type SshVpsProfile, useSshStore } from '../../stores/sshStore';

interface SshServersModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SshServersModal: React.FC<SshServersModalProps> = ({ isOpen, onClose }) => {
  const {
    profiles,
    isLoading,
    testingProfileId,
    lastTestResult,
    error,
    fetchProfiles,
    saveProfile,
    deleteProfile,
    testConnection,
    clearError,
  } = useSshStore();

  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState('');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('22');
  const [username, setUsername] = useState('root');
  const [authMode, setAuthMode] = useState<'key' | 'password'>('key');
  const [keyPath, setKeyPath] = useState('');
  const [password, setPassword] = useState('');
  const [allowAgentSsh, setAllowAgentSsh] = useState(true);
  const [notes, setNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      void fetchProfiles();
    }
  }, [isOpen, fetchProfiles]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const resetForm = () => {
    setEditingId(undefined);
    setName('');
    setHost('');
    setPort('22');
    setUsername('root');
    setAuthMode('key');
    setKeyPath('');
    setPassword('');
    setAllowAgentSsh(true);
    setNotes('');
    clearError();
  };

  const selectForEdit = (p: SshVpsProfile) => {
    setEditingId(p.id);
    setName(p.name);
    setHost(p.host);
    setPort(String(p.port));
    setUsername(p.username);
    setAuthMode(p.authMode);
    setKeyPath(p.keyPath || '');
    setPassword('');
    setAllowAgentSsh(p.allowAgentSsh);
    setNotes(p.notes || '');
    clearError();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    const saved = await saveProfile({
      id: editingId,
      name,
      host,
      port: Number.parseInt(port, 10) || 22,
      username,
      authMode,
      keyPath: keyPath.trim() || undefined,
      password: password || undefined,
      allowAgentSsh,
      notes: notes.trim() || undefined,
    });
    setIsSaving(false);
    if (saved) {
      resetForm();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label="VPS / SSH-серверы (Explicit Gateway)"
    >
      <div className="w-full max-w-3xl rounded-xl border border-[#243041] bg-[#0E141C] text-[#E2E8F0] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#1E293B] bg-[#141C26] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Server className="h-5 w-5 text-[#5BF0B8]" />
            <div>
              <h2 className="text-sm font-semibold text-[#F8FAFC]">
                VPS / SSH-серверы (Air-Gapped Explicit Gateway)
              </h2>
              <p className="text-[11px] text-[#94A3B8]">
                Read-only диагностика для AI-агента разрешена только для включённых серверов. Пароли
                шифруются через Windows DPAPI.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно SSH-серверов"
            className="rounded-lg p-1.5 text-[#94A3B8] hover:bg-[#1E293B] hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-5 overflow-y-auto">
          {/* Left: Saved VPS Profiles */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
                Сохранённые VPS ({profiles.length})
              </span>
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex items-center gap-1 rounded-md border border-[#334155] bg-[#141C26] px-2 py-1 text-[11px] text-[#5BF0B8] hover:bg-[#1E293B] cursor-pointer"
              >
                <Plus className="h-3 w-3" />
                Новый
              </button>
            </div>

            {isLoading ? (
              <div className="text-xs text-[#94A3B8] py-4">Загрузка профилей...</div>
            ) : profiles.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#334155] p-4 text-xs text-[#94A3B8]">
                Пока нет добавленных VPS. Заполните форму справа — после сохранения агент сможет
                выполнять read-only диагностику (логи, CPU, nginx, docker) прямо из чата.
              </div>
            ) : (
              <div className="space-y-2">
                {profiles.map((p) => (
                  <div
                    key={p.id}
                    className={`rounded-lg border p-3 transition-colors ${
                      editingId === p.id
                        ? 'border-[#5BF0B8]/60 bg-[#14232C]'
                        : 'border-[#1E293B] bg-[#141C26] hover:border-[#334155]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => selectForEdit(p)}
                        className="text-left flex-1 cursor-pointer"
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-[#F8FAFC]">{p.name}</span>
                          {p.allowAgentSsh && (
                            <span className="rounded bg-[#123B2E] px-1.5 py-0.5 text-[10px] text-[#5BF0B8]">
                              AI ON
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-[#94A3B8] mt-0.5">
                          {p.username}@{p.host}:{p.port}
                        </div>
                        <div className="flex items-center gap-1.5 text-[10px] text-[#64748B] mt-1">
                          {p.authMode === 'password' ? (
                            <>
                              <Lock className="h-3 w-3 text-[#9B77F5]" />
                              <span>
                                DPAPI пароль {p.hasPassword ? '(сохранён)' : '(не задан)'}
                              </span>
                            </>
                          ) : (
                            <>
                              <KeyRound className="h-3 w-3 text-[#5BF0B8]" />
                              <span>{p.keyPath || '~/.ssh (системный ключ)'}</span>
                            </>
                          )}
                        </div>
                      </button>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void testConnection(p.id)}
                          disabled={testingProfileId === p.id}
                          title="Проверить подключение"
                          aria-label={`Проверить подключение к ${p.name}`}
                          className="rounded p-1.5 text-[#5BF0B8] hover:bg-[#1E293B] disabled:opacity-50 cursor-pointer"
                        >
                          <Play className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteProfile(p.id)}
                          title="Удалить профиль"
                          aria-label={`Удалить профиль ${p.name}`}
                          className="rounded p-1.5 text-[#F87171] hover:bg-[#1E293B] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {lastTestResult && (
              <div
                className={`rounded-lg border p-2.5 text-[11px] font-mono ${
                  lastTestResult.success
                    ? 'border-[#5BF0B8]/40 bg-[#123B2E]/30 text-[#5BF0B8]'
                    : 'border-[#F87171]/40 bg-[#4A1D24]/30 text-[#FCA5A5]'
                }`}
              >
                <div className="flex items-center gap-1.5 font-sans font-semibold mb-1">
                  {lastTestResult.success ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {lastTestResult.profileName} ({lastTestResult.latencyMs} мс, exit{' '}
                    {lastTestResult.exitCode})
                  </span>
                </div>
                <pre className="whitespace-pre-wrap break-all max-h-24 overflow-y-auto text-[10px]">
                  {lastTestResult.stdout || lastTestResult.stderr || '(пустой вывод)'}
                </pre>
              </div>
            )}
          </div>

          {/* Right: Add / Edit Form */}
          <form
            onSubmit={handleSubmit}
            className="space-y-3 rounded-lg border border-[#1E293B] bg-[#141C26] p-4"
          >
            <div className="text-xs font-semibold text-[#F8FAFC]">
              {editingId ? 'Редактировать VPS' : 'Добавить новый VPS'}
            </div>

            {error && (
              <div className="rounded border border-[#F87171]/40 bg-[#4A1D24]/40 px-2.5 py-1.5 text-[11px] text-[#FCA5A5]">
                {error}
              </div>
            )}

            <div>
              <label htmlFor="ssh-name" className="block text-[11px] text-[#94A3B8] mb-1">
                Название профиля
              </label>
              <input
                id="ssh-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Например: Main VPS"
                className="w-full rounded-md border border-[#334155] bg-[#0E141C] px-2.5 py-1.5 text-xs text-[#F8FAFC] focus:border-[#5BF0B8] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label htmlFor="ssh-host" className="block text-[11px] text-[#94A3B8] mb-1">
                  Host / IP
                </label>
                <input
                  id="ssh-host"
                  type="text"
                  required
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  placeholder="132.243.29.40"
                  className="w-full rounded-md border border-[#334155] bg-[#0E141C] px-2.5 py-1.5 text-xs font-mono text-[#F8FAFC] focus:border-[#5BF0B8] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="ssh-port" className="block text-[11px] text-[#94A3B8] mb-1">
                  Порт
                </label>
                <input
                  id="ssh-port"
                  type="number"
                  min={1}
                  max={65535}
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  className="w-full rounded-md border border-[#334155] bg-[#0E141C] px-2.5 py-1.5 text-xs font-mono text-[#F8FAFC] focus:border-[#5BF0B8] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="ssh-user" className="block text-[11px] text-[#94A3B8] mb-1">
                  Пользователь
                </label>
                <input
                  id="ssh-user"
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="root"
                  className="w-full rounded-md border border-[#334155] bg-[#0E141C] px-2.5 py-1.5 text-xs font-mono text-[#F8FAFC] focus:border-[#5BF0B8] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="ssh-auth" className="block text-[11px] text-[#94A3B8] mb-1">
                  Авторизация
                </label>
                <select
                  id="ssh-auth"
                  value={authMode}
                  onChange={(e) => setAuthMode(e.target.value as 'key' | 'password')}
                  className="w-full rounded-md border border-[#334155] bg-[#0E141C] px-2.5 py-1.5 text-xs text-[#F8FAFC] focus:border-[#5BF0B8] focus:outline-none"
                >
                  <option value="key">SSH-ключ (OpenSSH)</option>
                  <option value="password">Пароль (Windows DPAPI)</option>
                </select>
              </div>
            </div>

            {authMode === 'key' ? (
              <div>
                <label htmlFor="ssh-key" className="block text-[11px] text-[#94A3B8] mb-1">
                  Путь к ключу (необязательно — по умолчанию ~/.ssh/id_ed25519)
                </label>
                <input
                  id="ssh-key"
                  type="text"
                  value={keyPath}
                  onChange={(e) => setKeyPath(e.target.value)}
                  placeholder="C:\Users\Home\.ssh\id_ed25519"
                  className="w-full rounded-md border border-[#334155] bg-[#0E141C] px-2.5 py-1.5 text-xs font-mono text-[#F8FAFC] focus:border-[#5BF0B8] focus:outline-none"
                />
              </div>
            ) : (
              <div>
                <label htmlFor="ssh-pwd" className="block text-[11px] text-[#94A3B8] mb-1">
                  Пароль SSH (шифруется в Windows DPAPI)
                </label>
                <input
                  id="ssh-pwd"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={editingId ? 'Оставьте пустым, чтобы не менять' : 'Введите пароль'}
                  className="w-full rounded-md border border-[#334155] bg-[#0E141C] px-2.5 py-1.5 text-xs text-[#F8FAFC] focus:border-[#5BF0B8] focus:outline-none"
                />
              </div>
            )}

            <div>
              <label htmlFor="ssh-notes" className="block text-[11px] text-[#94A3B8] mb-1">
                Заметка
              </label>
              <input
                id="ssh-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Например: Xray / Nginx production"
                className="w-full rounded-md border border-[#334155] bg-[#0E141C] px-2.5 py-1.5 text-xs text-[#F8FAFC] focus:border-[#5BF0B8] focus:outline-none"
              />
            </div>

            <label className="flex items-center gap-2 rounded-md border border-[#1E293B] bg-[#0E141C] px-3 py-2 cursor-pointer">
              <input
                type="checkbox"
                checked={allowAgentSsh}
                onChange={(e) => setAllowAgentSsh(e.target.checked)}
                className="accent-[#5BF0B8]"
              />
              <ShieldCheck className="h-4 w-4 text-[#5BF0B8] shrink-0" />
              <span className="text-[11px] text-[#E2E8F0]">
                Разрешить AI-агенту read-only SSH-диагностику (опасные команды всё равно требуют
                подтверждения)
              </span>
            </label>

            <button
              type="submit"
              disabled={isSaving}
              className="w-full rounded-lg bg-[#5BF0B8] px-3 py-2 text-xs font-semibold text-[#0E141C] hover:bg-[#4AD8A2] disabled:opacity-50 transition-colors cursor-pointer"
            >
              {isSaving ? 'Сохранение...' : editingId ? 'Обновить профиль VPS' : 'Сохранить VPS'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
