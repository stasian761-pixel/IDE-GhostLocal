import { AlertTriangle, ArrowLeft, ArrowRight, FolderPlus, Rocket, X } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { DeploymentResultSummary, WizardStep } from '../../core/ipc/projectWizardTypes';
import { useAppStore } from '../../stores/appStore';
import { useProjectWizardStore } from '../../stores/projectWizardStore';
import { useWelcomeStore } from '../../stores/welcomeStore';
import { AiKickstartStep } from './AiKickstartStep';
import { DeploymentStepView } from './DeploymentStepView';
import { ProjectConfiguratorStep } from './ProjectConfiguratorStep';
import { TemplateCatalogGrid } from './TemplateCatalogGrid';

const WIZARD_STEPS: ReadonlyArray<{ step: WizardStep; label: string }> = [
  { step: 1, label: '1. Шаблон' },
  { step: 2, label: '2. Конфигурация' },
  { step: 3, label: '3. AI Kickstart' },
  { step: 4, label: '4. Развертывание' },
];

const WizardStepper: React.FC<{ currentStep: WizardStep }> = ({ currentStep }) => (
  <ol
    aria-label="Шаги мастера создания проекта"
    className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--card)]/70 px-5 py-2.5"
  >
    {WIZARD_STEPS.map((item) => {
      const isActive = item.step === currentStep;
      const isCompleted = item.step < currentStep;
      return (
        <li
          key={item.step}
          aria-current={isActive ? 'step' : undefined}
          className={`rounded-lg px-3 py-1 text-xs font-medium ${
            isActive
              ? 'bg-[var(--primary)]/15 text-[var(--primary)]'
              : isCompleted
                ? 'bg-[var(--muted)] text-[var(--foreground)]'
                : 'text-[var(--muted-foreground)]'
          }`}
        >
          {item.label}
        </li>
      );
    })}
  </ol>
);

const WizardFooter: React.FC<{
  step: WizardStep;
  canProceedStep1: boolean;
  canProceedStep2: boolean;
  isBusy: boolean;
  hasSummary: boolean;
  onBack: () => void;
  onNext: () => void;
  onDeploy: () => void;
}> = ({ step, canProceedStep1, canProceedStep2, isBusy, hasSummary, onBack, onNext, onDeploy }) => (
  <footer className="flex items-center justify-between border-t border-[var(--border)] bg-[var(--card)] px-5 py-3">
    <div>
      {step > 1 && !hasSummary && (
        <button
          type="button"
          disabled={isBusy}
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-1.5 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50 cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Назад</span>
        </button>
      )}
    </div>

    <div className="flex items-center gap-2">
      {step < 3 && (
        <button
          type="button"
          disabled={isBusy || (step === 1 ? !canProceedStep1 : !canProceedStep2)}
          onClick={onNext}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--primary)] px-4 py-1.5 text-xs font-semibold text-[var(--primary-foreground)] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50 cursor-pointer"
        >
          <span>Далее</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      )}
      {step === 3 && (
        <button
          type="button"
          disabled={isBusy}
          onClick={onDeploy}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--primary)] px-4 py-1.5 text-xs font-semibold text-[var(--primary-foreground)] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50 cursor-pointer"
        >
          <Rocket className="h-3.5 w-3.5" />
          <span>Создать проект!</span>
        </button>
      )}
    </div>
  </footer>
);

const ProjectWizardContent: React.FC = () => {
  const {
    step,
    templates,
    activeCategory,
    selectedTemplateId,
    projectName,
    parentPath,
    validation,
    flags,
    promptText,
    generatedArtifacts,
    isLoadingTemplates,
    isValidating,
    isGeneratingAi,
    isDeploying,
    deploymentProgress,
    deploymentSummary,
    error,
  } = useProjectWizardStore(
    useShallow((s) => ({
      step: s.step,
      templates: s.templates,
      activeCategory: s.activeCategory,
      selectedTemplateId: s.selectedTemplateId,
      projectName: s.projectName,
      parentPath: s.parentPath,
      validation: s.validation,
      flags: s.flags,
      promptText: s.promptText,
      generatedArtifacts: s.generatedArtifacts,
      isLoadingTemplates: s.isLoadingTemplates,
      isValidating: s.isValidating,
      isGeneratingAi: s.isGeneratingAi,
      isDeploying: s.isDeploying,
      deploymentProgress: s.deploymentProgress,
      deploymentSummary: s.deploymentSummary,
      error: s.error,
    })),
  );

  const closeWizard = useProjectWizardStore((s) => s.closeWizard);
  const setStep = useProjectWizardStore((s) => s.setStep);
  const setActiveCategory = useProjectWizardStore((s) => s.setActiveCategory);
  const selectTemplate = useProjectWizardStore((s) => s.selectTemplate);
  const setProjectName = useProjectWizardStore((s) => s.setProjectName);
  const setParentPath = useProjectWizardStore((s) => s.setParentPath);
  const toggleFlag = useProjectWizardStore((s) => s.toggleFlag);
  const setPromptText = useProjectWizardStore((s) => s.setPromptText);
  const validatePath = useProjectWizardStore((s) => s.validatePath);
  const applySuggestedName = useProjectWizardStore((s) => s.applySuggestedName);
  const runAiKickstart = useProjectWizardStore((s) => s.runAiKickstart);
  const abortAiKickstart = useProjectWizardStore((s) => s.abortAiKickstart);
  const executeDeployment = useProjectWizardStore((s) => s.executeDeployment);
  const cancelDeployment = useProjectWizardStore((s) => s.cancelDeployment);
  const initDeploymentProgressListener = useProjectWizardStore(
    (s) => s.initDeploymentProgressListener,
  );
  const clearError = useProjectWizardStore((s) => s.clearError);

  useEffect(() => {
    let isMounted = true;
    let unlistenFn: (() => void) | undefined;
    void initDeploymentProgressListener().then((unlisten) => {
      if (isMounted) {
        unlistenFn = unlisten;
      } else {
        unlisten();
      }
    });
    return () => {
      isMounted = false;
      unlistenFn?.();
    };
  }, [initDeploymentProgressListener]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented || isDeploying) {
          return;
        }
        e.preventDefault();
        closeWizard();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [closeWizard, isDeploying]);

  const handleOpenCreatedProject = useCallback(
    async (summary: DeploymentResultSummary) => {
      const opened = await useWelcomeStore.getState().selectProject(summary.projectPath);
      if (opened) {
        useAppStore.getState().setActiveProject(opened.id, opened.path, opened.name);
      } else {
        useAppStore
          .getState()
          .setActiveProject(`wizard-${Date.now()}`, summary.projectPath, projectName.trim());
      }
      closeWizard();
    },
    [closeWizard, projectName],
  );

  const canProceedStep1 = Boolean(selectedTemplateId);
  const canProceedStep2 = Boolean(validation?.isValid && !validation.isCollision);
  const isBusy = isDeploying || isGeneratingAi;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="project-wizard-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
    >
      <div className="flex h-[84vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--background)] shadow-2xl">
        <header className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--card)] px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--primary)]/15 text-[var(--primary)]">
              <FolderPlus className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="project-wizard-title"
                className="text-sm font-semibold text-[var(--foreground)]"
              >
                Мастер создания проекта
              </h2>
              <p className="text-[11px] text-[var(--muted-foreground)]">
                100% оффлайн-шаблоны • AI Project Kickstart • Git + CP-000 + RAG
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isDeploying}
            onClick={closeWizard}
            aria-label="Закрыть мастер создания проекта"
            className="rounded-lg p-1.5 text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-40 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <WizardStepper currentStep={step} />

        {error && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 border-b border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-5 py-2.5 text-xs text-[var(--destructive)]"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={clearError}
              aria-label="Скрыть ошибку"
              className="rounded p-1 hover:bg-[var(--destructive)]/20"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div className="flex-1 overflow-hidden p-5">
          {step === 1 && (
            <TemplateCatalogGrid
              templates={templates}
              activeCategory={activeCategory}
              selectedTemplateId={selectedTemplateId}
              isLoading={isLoadingTemplates}
              onSelectCategory={setActiveCategory}
              onSelectTemplate={selectTemplate}
            />
          )}

          {step === 2 && (
            <ProjectConfiguratorStep
              projectName={projectName}
              parentPath={parentPath}
              validation={validation}
              isValidating={isValidating}
              flags={flags}
              onChangeProjectName={setProjectName}
              onChangeParentPath={setParentPath}
              onValidatePath={validatePath}
              onApplySuggestedName={applySuggestedName}
              onToggleFlag={toggleFlag}
            />
          )}

          {step === 3 && (
            <AiKickstartStep
              promptText={promptText}
              generatedArtifacts={generatedArtifacts}
              isGeneratingAi={isGeneratingAi}
              onChangePrompt={setPromptText}
              onRunKickstart={() => void runAiKickstart()}
              onAbortKickstart={() => void abortAiKickstart()}
              onSkipAi={() => void executeDeployment()}
            />
          )}

          {step === 4 && (
            <DeploymentStepView
              isDeploying={isDeploying}
              progress={deploymentProgress}
              summary={deploymentSummary}
              onStartDeployment={() => void executeDeployment()}
              onCancelDeployment={() => void cancelDeployment()}
              onOpenProject={(summary) => void handleOpenCreatedProject(summary)}
            />
          )}
        </div>

        <WizardFooter
          step={step}
          canProceedStep1={canProceedStep1}
          canProceedStep2={canProceedStep2}
          isBusy={isBusy}
          hasSummary={Boolean(deploymentSummary)}
          onBack={() => setStep((step - 1) as WizardStep)}
          onNext={() => setStep((step + 1) as WizardStep)}
          onDeploy={() => void executeDeployment()}
        />
      </div>
    </div>
  );
};

export const ProjectWizardModal: React.FC = () => {
  const isOpen = useProjectWizardStore((s) => s.isOpen);
  if (!isOpen) {
    return null;
  }
  return <ProjectWizardContent />;
};
