---
name: ui-design-localghost
description: >-
  Активирует Регламент-05: UI/UX и дизайн-система «Bright & Balanced Dark» для LocalGhost IDE.
  Используй ВСЕГДА при создании, изменении или ревью UI-компонентов, экранов, цветов, типографики,
  Monaco Editor, xterm терминала, виртуализированных списков и glassmorphism-эффектов.
  Команда вызова: /ui или /design.
---

# Навык: UI/UX и дизайн-система «Bright & Balanced Dark»

> **Правило-источник:** [05-ui-design-ergonomics-rules.md](file:///k:/New%20project%20IDE/Rules/05-ui-design-ergonomics-rules.md)  
> **Команда вызова:** `/ui`, `/design`  
> **Проект:** LocalGhost IDE — React 19 + Tailwind CSS + Radix UI + Monaco + xterm.js

---

## Когда активировать

- Создание или изменение любого UI-компонента (`.tsx` файлы)
- Работа с экранами SCR-01..SCR-13 (Welcome, Workspace, Checkpoints, Memory и др.)
- Добавление цветов, токенов Tailwind CSS или CSS-переменных
- Реализация списков с виртуализацией (Quick Open, дерево файлов, таймлайн)
- Настройка Monaco Editor или xterm.js
- Реализация glassmorphism-эффектов (backdrop-blur, aurora background)
- Code review фронтенд-компонентов

---

## Пошаговый протокол для агента

### Шаг 1. Аудит дизайн-токенов
При использовании цветов в коде:

```typescript
// ЗАПРЕЩЕНО: хардкод цветов
<div className="bg-[#000000] text-[#ffffff]">...</div>
<div style={{ backgroundColor: '#000', color: '#fff' }}>...</div>

// ПРАВИЛЬНО: CSS-переменные через Tailwind-токены
<div className="bg-background text-foreground">...</div>
<div className="bg-card text-card-foreground">...</div>
<div className="bg-primary text-primary-foreground">...</div>
```

Авторизованный список токенов:
- `bg-background` / `text-foreground` — основной фон и текст (`oklch(0.19 0.018 250)` / `#0E141C`)
- `bg-card` / `text-card-foreground` — панели и карточки (`oklch(0.225 0.02 250)` / `#151D25`)
- `bg-primary` / `text-primary-foreground` — акцент (мята `#5BF0B8`)
- `bg-muted` / `text-muted-foreground` — вторичные элементы
- `bg-accent` / `text-accent-foreground` — hover и фокус (violet `#9B77F5`)
- `bg-destructive` / `text-destructive-foreground` — ошибки (coral `#F05050`)

### Шаг 2. Проверка матрицы состояний UI
Для каждого нового компонента проверить полноту состояний по стандарту Road Map 3.0:

```typescript
// Шаблон компонента с полной матрицей состояний
type CheckpointCardProps = {
  state:
    | { status: 'loading' }
    | { status: 'idle'; checkpoint: Checkpoint }
    | { status: 'rolling-back'; progress: number }
    | { status: 'success'; restoredAt: Date }
    | { status: 'error'; message: string };
};

function CheckpointCard({ state }: CheckpointCardProps) {
  if (state.status === 'loading') return <SkeletonCard />;
  if (state.status === 'error') return <ErrorCard message={state.message} />;
  if (state.status === 'rolling-back') return <ProgressCard progress={state.progress} />;
  if (state.status === 'success') return <SuccessCard />;
  return <CheckpointContent checkpoint={state.checkpoint} />;
}
```

### Шаг 3. Виртуализация списков
Для списков с потенциально > 100 элементами обязателен `@tanstack/react-virtual`:

```typescript
import { useVirtualizer } from '@tanstack/react-virtual';

function FileList({ files }: { files: FileEntry[] }) {
  const parentRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: files.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 28, // высота строки файла в px
  });

  return (
    <div ref={parentRef} className="h-full overflow-auto">
      <div style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map(item => (
          <FileRow key={files[item.index].path} file={files[item.index]} style={item} />
        ))}
      </div>
    </div>
  );
}
```

### Шаг 4. Monaco Editor — правила конфигурации
```typescript
<MonacoEditor
  theme="localghost-dark"      // кастомная тема OKLCH
  options={{
    fontFamily: 'JetBrains Mono, monospace',
    fontSize: 14,
    minimap: { enabled: true },
    scrollBeyondLastLine: false,
    renderWhitespace: 'boundary',
    bracketPairColorization: { enabled: true },
  }}
/>

// DiffEditor — строго для Checkpoint View
<DiffEditor
  original={checkpoint.before}
  modified={checkpoint.after}
  options={{ renderSideBySide: true, readOnly: true }}
/>
```

### Шаг 5. xterm.js — правила конфигурации
```typescript
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebglAddon } from '@xterm/addon-webgl';

const terminal = new Terminal({
  fontFamily: 'JetBrains Mono, monospace',
  fontSize: 14,
  theme: {
    background: '#0E141C',  // --background
    foreground: '#E1E9EF',  // --foreground
    cursor:     '#5BF0B8',  // --primary
  },
  scrollback: 5000,
});

const fitAddon = new FitAddon();
const webglAddon = new WebglAddon();

terminal.loadAddon(fitAddon);
terminal.loadAddon(webglAddon);  // GPU-ускорение на RX 580
terminal.open(containerElement);
fitAddon.fit();
```

### Шаг 6. Glassmorphism-компоненты
```typescript
// Glassmorphism для плавающих панелей (Quick Open, Context Menu)
<div className="
  bg-card/80 backdrop-blur-[16px] 
  border border-white/8 
  shadow-[0_8px_32px_rgba(0,0,0,0.6)]
  rounded-lg
">
  {children}
</div>
```

### Шаг 7. Checklist перед DONE
- [ ] Нет хардкода `#000000`, `#FFFFFF`, `#ffffff` или `#000` в коде.
- [ ] Все цвета используют CSS-переменные (`bg-background`, `text-primary`, etc.).
- [ ] Компонент поддерживает минимум 5 состояний матрицы UI States.
- [ ] Список с > 100 элементами использует `@tanstack/react-virtual`.
- [ ] Monaco Editor использует тему `localghost-dark` и шрифт `JetBrains Mono`.
- [ ] xterm.js подключен с WebGL аддоном.
- [ ] Плавающие панели используют `backdrop-blur` glassmorphism.
- [ ] Шрифты подключены как `@font-face` локально, не через Google Fonts CDN.
