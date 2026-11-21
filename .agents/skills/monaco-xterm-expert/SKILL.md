---
name: monaco-xterm-expert
description: >-
  Оптимизация и жизненный цикл тяжелых UI-компонентов Monaco Editor Core и xterm.js WebGL в LocalGhost IDE.
  Используй ВСЕГДА при работе с редактором кода Monaco, DiffEditor, xterm Canvas/WebGL,
  предотвращении утечек памяти WebView2, вызове editor.dispose() / model.dispose(),
  обработке webglcontextlost на RX 580, интеграции сплит-панелей и изолировании клавиатурных хоткеев.
  Команды вызова: /monaco-xterm, /perf-ui.
---

# Навык: Monaco Editor & Terminal Performance Engineer (`monaco-xterm-expert`)

> **Проект:** LocalGhost IDE — 100% Offline-First AI-IDE  
> **Связанные регламенты:**  
> - 🎨 [05-ui-design-ergonomics-rules.md](file:///k:/New%20project%20IDE/Rules/05-ui-design-ergonomics-rules.md)  
> - 📜 [06-typescript-tauri-desktop-rules.md](file:///k:/New%20project%20IDE/Rules/06-typescript-tauri-desktop-rules.md)  
> - 🖥️ [11-monaco-xterm-lifecycle-rules.md](file:///k:/New%20project%20IDE/Rules/11-monaco-xterm-lifecycle-rules.md)  
> **Команды вызова:** `/monaco-xterm`, `/perf-ui`  
> **Ключевые пакеты:** `@monaco-editor/react`, `@xterm/xterm`, `@xterm/addon-webgl`, `@xterm/addon-fit`, `@tanstack/react-virtual`

---

## 1. Назначение и контекст применения

Навык **`monaco-xterm-expert`** регламентирует разработку, профилирование и оптимизацию интерфейсных компонентов с повышенным потреблением ресурсов в LocalGhost IDE. Гарантирует предотвращение утечек памяти (Memory Leaks) в процессе WebView2, аппаратное WebGL-ускорение терминала на видеокарте AMD RX 580 с автоматическим откатом на Canvas при сбоях и стабильные 60 FPS при виртуализации списков свыше 50 000 элементов.

---

## 2. Пошаговый протокол реализации

### Шаг 1. Паттерн безопасного уничтожения инстансов (Disposal Pattern)
Каждый компонент, инкапсулирующий Monaco Editor или @xterm/xterm, обязан содержать очистку в `useEffect`:

```typescript
// Очистка инстанса Monaco
useEffect(() => {
  let isMounted = true;
  const editor = monaco.editor.create(domRef.current!, {
    theme: 'localghost-dark',
    fontFamily: 'JetBrains Mono, monospace',
    fontSize: 13,
    automaticLayout: false, // Отключаем медленный внутренний интервальный поллинг
  });

  return () => {
    isMounted = false;
    const model = editor.getModel();
    if (model) {
      model.dispose(); // Освобождаем RAM от текста и токенов
    }
    editor.dispose(); // Уничтожаем слушатели и DOM-ноды редактора
  };
}, [fileId]);
```

### Шаг 2. Аппаратное ускорение xterm.js с защитой от сбоя GPU (RX 580)
Интеграция WebGL-рендерера с перехватом события потери контекста:

```typescript
const term = new Terminal({
  fontFamily: 'JetBrains Mono, monospace',
  fontSize: 13,
  theme: XTERM_LOCALGHOST_THEME,
});

const fitAddon = new FitAddon();
term.loadAddon(fitAddon);

try {
  const webglAddon = new WebGlAddon();
  webglAddon.onContextLoss(() => {
    console.warn('[xterm] GPU Context lost, switching to Canvas');
    webglAddon.dispose();
    term.loadAddon(new CanvasAddon());
  });
  term.loadAddon(webglAddon);
} catch (e) {
  term.loadAddon(new CanvasAddon());
}

term.open(containerRef.current!);
fitAddon.fit();
```

### Шаг 3. Дебаунсинг ресайза со сплит-панелями (ResizeObserver)
При перетаскивании разделителей сплит-панелей `react-resizable-panels` вызовы пересчета геометрии ограничиваются интервалом 50 мс:

```typescript
useEffect(() => {
  if (!containerRef.current) return;

  let timeoutId: number | null = null;
  const observer = new ResizeObserver(() => {
    if (timeoutId) cancelAnimationFrame(timeoutId);
    timeoutId = requestAnimationFrame(() => {
      editorRef.current?.layout();
      fitAddonRef.current?.fit();
    });
  });

  observer.observe(containerRef.current);
  return () => {
    if (timeoutId) cancelAnimationFrame(timeoutId);
    observer.disconnect();
  };
}, []);
```

### Шаг 4. Бесконфликтная навигация хоткеев (Focus Trap vs Global Hotkeys)
При фокусе внутри Monaco глобальные хоткеи палитры команд `Ctrl+Shift+P` и Quick Open `Ctrl+P` регистрируются на верхнем уровне через `react-hotkeys-hook` с параметром:
`{ enableOnFormTags: true, preventDefault: true }`.

---

## 3. Чеклист проверки перед закрытием задачи

- [ ] Инстансы Monaco и текстовые модели уничтожаются при закрытии вкладки.
- [ ] Очищены слушатели `ResizeObserver` и таймеры анимаций.
- [ ] Терминал переходит на Canvas при искусственном сбое WebGL.
- [ ] Списки > 100 элементов рендерятся через `@tanstack/react-virtual`.
- [ ] Куча (JS Heap) в DevTools стабильна после 15 циклов открытия/закрытия файлов.
