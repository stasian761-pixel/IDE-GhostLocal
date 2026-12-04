import { Terminal, X } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { useCustomizationsStore } from '../../stores/customizationsStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';

interface CreateSkillModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const CreateSkillModal: React.FC<CreateSkillModalProps> = ({ isOpen, onClose }) => {
  const [skillName, setSkillName] = useState('');
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const saveNewSkill = useCustomizationsStore((state) => state.saveNewSkill);
  const projectPath = useWorkspaceStore((state) => state.projectPath);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!skillName.trim()) {
      setErrorMsg('Введите имя скилла');
      return;
    }
    if (!instructions.trim()) {
      setErrorMsg('Укажите инструкции для агента');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);

    const cleanName = skillName
      .trim()
      .replace(/^\//, '')
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '-');
    const desc = description.trim() || `Скилл ${cleanName}`;

    const res = await saveNewSkill(projectPath, cleanName, desc, instructions.trim());
    setIsSubmitting(false);

    if (res) {
      setSkillName('');
      setDescription('');
      setInstructions('');
      onClose();
    } else {
      setErrorMsg('Не удалось сохранить скилл. Проверьте права доступа.');
    }
  };

  return (
    <dialog
      open
      aria-modal="true"
      aria-labelledby="create-skill-title"
      className="fixed inset-0 z-70 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 w-full h-full border-none m-0"
    >
      <div className="w-full max-w-xl rounded-2xl border border-[#1E293B] bg-[#0E141C] text-[#E2E8F0] shadow-2xl flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#1E293B] bg-[#141B24] px-5 py-3">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-[#5BF0B8]" />
            <h2 id="create-skill-title" className="text-sm font-semibold text-[#E2E8F0]">
              Создать новый навык (Skill)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно"
            className="rounded-lg p-1 text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#E2E8F0] transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 flex flex-col gap-4 text-xs">
          {errorMsg && (
            <div className="p-2.5 rounded-lg bg-red-950/40 border border-red-800/50 text-red-300 text-xs">
              {errorMsg}
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="skill-name-input" className="text-[11px] font-medium text-[#94A3B8]">
              Имя команды / вызова (без слэша)
            </label>
            <div className="flex items-center rounded-lg border border-[#1E293B] bg-[#141B24] px-3 focus-within:border-[#5BF0B8]">
              <span className="text-[#5BF0B8] font-mono mr-1">/</span>
              <input
                id="skill-name-input"
                type="text"
                value={skillName}
                onChange={(e) => setSkillName(e.target.value)}
                placeholder="my-automation-tool"
                className="w-full py-2 bg-transparent text-[#E2E8F0] placeholder-[#64748B] focus:outline-none font-mono"
                required
              />
            </div>
            <span className="text-[10px] text-[#64748B]">
              Файл будет сохранён в{' '}
              <span className="font-mono text-[#5BF0B8]">
                .agents/skills/{skillName || '<name>'}/SKILL.md
              </span>
            </span>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="skill-desc-input" className="text-[11px] font-medium text-[#94A3B8]">
              Краткое описание (будет отображаться в автодополнении)
            </label>
            <input
              id="skill-desc-input"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Выполняет автоматическую проверку и анализ кода..."
              className="w-full rounded-lg border border-[#1E293B] bg-[#141B24] px-3 py-2 text-[#E2E8F0] placeholder-[#64748B] focus:outline-none focus:border-[#5BF0B8]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="skill-instructions-input"
              className="text-[11px] font-medium text-[#94A3B8]"
            >
              Инструкции для AI-агента (Markdown)
            </label>
            <textarea
              id="skill-instructions-input"
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="# Инструкции&#10;Когда пользователь вызывает команду, агент обязан..."
              rows={6}
              className="w-full rounded-lg border border-[#1E293B] bg-[#141B24] p-3 text-[#E2E8F0] placeholder-[#64748B] focus:outline-none focus:border-[#5BF0B8] font-mono text-[11px] resize-none leading-relaxed"
              required
            />
          </div>

          <div className="mt-2 flex items-center justify-end gap-2 pt-3 border-t border-[#1E293B]">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg border border-[#1E293B] text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#E2E8F0] transition-colors cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-1.5 rounded-lg bg-[#5BF0B8] text-[#0E141C] font-semibold hover:bg-[#5BF0B8]/90 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {isSubmitting ? 'Сохранение...' : 'Создать'}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
};
