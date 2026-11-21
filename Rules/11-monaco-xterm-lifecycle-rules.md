# Регламент 11: Жизненный цикл тяжелых UI-компонентов (Monaco Editor & xterm.js WebGL)

> **Статус:** ✅ Обязательный нормативный стандарт (Road Map 3.0 / Gate C1–C2)  
> **Проект:** LocalGhost IDE — 100% Offline-First AI-IDE  
> **Раздел:** `Rules/` — Нормативные регламенты проекта  
> **Смежные документы:**  
> - 🎨 [05-ui-design-ergonomics-rules.md](file:///k:/New%20project%20IDE/Rules/05-ui-design-ergonomics-rules.md) — Эргономика UI и дизайн-система  
> - 📜 [06-typescript-tauri-desktop-rules.md](file:///k:/New%20project%20IDE/Rules/06-typescript-tauri-desktop-rules.md) — Стандарты фронтенда TypeScript  
> - 🛠️ [stack.md](file:///k:/New%20project%20IDE/docs/Develop/Stack/stack.md) — Спецификация UI-библиотек (секция 3.2)  

---

## 1. Фундаментальный принцип

**Monaco Editor Core** и **@xterm/xterm Canvas/WebGL** — это наиболее тяжелые компоненты фронтенда LocalGhost IDE, работающие напрямую со сложными DOM-структурами, WebGL-контекстами и буферами памяти.  
Несоблюдение правил освобождения ресурсов приводит к лавинообразным утечкам оперативной памяти в процессе WebView2, деградации FPS до $<15$ и крашам графического контекста на видеокартах AMD Radeon RX 580.

---

## 2. Управление памятью и уничтожение моделей Monaco Editor

1. **Обязательный вызов `dispose()`:**
   При закрытии вкладки файла, скрытии сплит-диффа или размонтировании компонента редактора обязательно вызываются методы `editor.dispose()` и уничтожаются неиспользуемые текстовые модели `model.dispose()`.

```typescript
// ПРАВИЛЬНО: Очистка инстанса Monaco в React useEffect
useEffect(() => {
  const editorInstance = monaco.editor.create(containerRef.current!, {
    theme: 'localghost-dark',
    automaticLayout: false, // Отключаем автоматический поллинг layout
  });

  return () => {
    const currentModel = editorInstance.getModel();
    if (currentModel) {
      currentModel.dispose(); // Освобождаем память модели
    }
    editorInstance.dispose(); // Уничтожаем инстанс редактора
  };
}, [fileId]);
```

2. **Запрет скрытия редактора через `display: none` с живым WebGL:**
   Неактивные вкладки редактора либо отмонтируются с сохранением позиции курсора в легковесном Zustand-сторе, либо переводятся в пассивный режим с остановкой рендеринга декораций.

3. **Ограничение количества живых моделей в памяти:**
   Пул одновременно удерживаемых в памяти моделей Monaco ограничивается 10 последними открытыми файлами (LRU Cache). Старые модели выгружаются на диск SQLite.

---

## 3. xterm.js WebGL и отказоустойчивость графического контекста

1. **Двухуровневый рендерер с Fallback:**
   По умолчанию для терминала активируется аппаратное WebGL-ускорение через `@xterm/addon-webgl`.  
   Обязательна обработка события потери контекста GPU (`webglcontextlost`) на AMD RX 580:

```typescript
// Перехват сбоя WebGL и откат на Canvas
try {
  const webglAddon = new WebGlAddon();
  webglAddon.onContextLoss(() => {
    console.warn('[xterm] GPU Context lost, falling back to Canvas Addon');
    webglAddon.dispose();
    term.loadAddon(new CanvasAddon());
  });
  term.loadAddon(webglAddon);
} catch (e) {
  term.loadAddon(new CanvasAddon());
}
```

2. **Очистка терминальных сессий:**
   При закрытии сессии PTY обязательно вызываются `term.dispose()` и освобождаются дескрипторы PTY на стороне Rust ядра (`plugin:pty|kill`).

---

## 4. Разрешение конфликтов клавиатурных событий (Focus & Hotkeys)

1. **Конфликт `react-hotkeys-hook` и Monaco Editor:**
   Monaco Editor по умолчанию перехватывает `keydown` внутри своего фокуса.  
   Глобальные хоткеи IDE (`Ctrl+K`, `Ctrl+P`, `Ctrl+Shift+P`, `Ctrl+~` терминал) регистрируются с флагом `enableOnFormTags: true` и `preventDefault: true`.
2. **Focus Trap в модальных окнах и визардах:**
   При открытии визарда создания проекта (SCR-13) или модального окна настроек (SCR-07) редактор Monaco временно теряет фокус, а клавиатурный фокус блокируется внутри Radix UI Dialog.

---

## 5. Плавный ресайзинг (Split Panes & Virtualization)

1. **Дебаунсинг ресайза (Debounced Resize):**
   При изменении размеров сплит-панелей `react-resizable-panels` вызовы `editor.layout()` и `fitAddon.fit()` дебаунсятся с интервалом $50$ мс через `ResizeObserver`, чтобы исключить фризы и просадки ниже 60 FPS:

```typescript
const debouncedFit = useDebounce(() => fitAddon.fit(), 50);
const resizeObserver = new ResizeObserver(() => debouncedFit());
resizeObserver.observe(containerRef.current!);
```

2. **Виртуализация длинных списков (`@tanstack/react-virtual`):**
   Любые списки элементов свыше 100 позиций (таймлайн чекпоинтов SCR-04, дерево коммитов SCR-09, нечеткий поиск Quick Open SCR-08) обязаны использовать виртуализацию строк с фиксированной или динамической высотой.

---

## 6. Чеклист приемки тяжелых UI-компонентов

- [ ] В `useEffect cleanup` вызываются `editor.dispose()` и `model.dispose()`.
- [ ] Терминал имеет автоматический fallback с WebGL на Canvas при сбое GPU.
- [ ] Очищены все `ResizeObserver` и таймеры дебаунса.
- [ ] Проверено отсутствие утечек памяти в DevTools (Heap Memory не растет при 20 переключениях вкладок).
- [ ] Перехват глобальных хоткеев `Ctrl+P` и `Ctrl+Shift+P` срабатывает даже при фокусе внутри Monaco.