# [FEAT-SCR13-025-SUB] Архитектура конвейера AI Project Kickstart: системные промпты, стриминг на Vulkan RX 580 и синтаксический парсер

> Родительская фича: [← FEAT-SCR13-025 Движок автономной AI-генерации проекта «AI Project Kickstart»](./README.md)  
> Экран интерфейса: [SCR-13: Мастер создания нового проекта по шаблонам (Шаг 3 и 4)](../../Screens/SCR-13-project-wizard.md)  

---

## 1. Назначение (Purpose)

Этот документ детально регламентирует технический пайплайн киллер-опции «AI Project Kickstart»: правила формирования системного контекста для модели `Qwen2.5-Coder-7B-Instruct`, протокол Server-Sent Events (SSE) стриминга через локальный порт `127.0.0.1:8080`, мониторинг скорости инференса (токенов/сек) на видеокарте AMD Radeon RX 580 и отказоустойчивый синтаксический разбор сгенерированных блоков кода в файлы проекта.

---

## 2. Входы и выходы (Inputs / Outputs)

- **Входные данные (Inputs):**
  - `user_task_prompt`: Текст задачи от пользователя (строка до 500 символов).
  - `target_stack`: Идентификатор выбранного стека (например, `react-vite-ts`).
  - `hardware_profile`: Параметры из Auto-Tuner (`-ngl 99`, Vulkan device id).
- **Выходные данные (Outputs):**
  - `KickstartArtifacts`: Набор из 3 сгенерированных файлов:
    - Файл доменных типов: `src/types/domain.ts`
    - Файл функционального компонента: `src/components/MainFeature.tsx`
    - Файл юнит-теста: `src/__tests__/mainFeature.test.ts`
  - Побочный эффект: Телеметрия инференса (время TTFT, средняя скорость т/с, расход VRAM).

---

## 3. Сквозной флоу и логика переходов (Flow & Transitions)

### Пошаговый сценарий:
1. **Сбор параметров и упаковка промпта:** При нажатии кнопки «Создать проект!» мастер склеивает системный шаблон стека с пользовательским текстом.
2. **Отправка локального POST-запроса:** Запрос передается по HTTP в локальный сокет `127.0.0.1:8080/v1/chat/completions` со стримингом (`stream: true`).
3. **SSE-стриминг и спидометр GPU:** Токены поступают в Rust-слой, который транслирует их через Tauri Events на фронтенд. Статус-бар обновляет счетчик токенов и скорость в реальном времени.
4. **AST-валидация и разделение:** По завершении стриминга синтаксический парсер находит блоки кодов с маркерами `[FILE: path]`, проверяет отсутствие синтаксических ошибок TypeScript/Rust.
5. **Инжекция в файловое дерево:** Файлы встраиваются в распакованный каркас шаблона перед фиксацией первого снимка `CP-000`.

### ASCII-диаграмма пайплайна генерации кода:
```text
┌───────────────────────┐     ┌────────────────────────┐
│ 👤 Промпт пользователя│ ──> │ ⚙ Сборка системного    │
└───────────────────────┘     │    контекста стека     │
                              └────────────────────────┘
                                           │
                                           ▼
                              ┌────────────────────────┐
                              │ ⏳ SSE Запрос к llama  │ (127.0.0.1:8080)
                              └────────────────────────┘
                                           │
                                           ▼
┌───────────────────────┐     < Аппаратный инференс    >
│ 📊 Телеметрия Vulkan  │ <── │ AMD RX 580 (~32 т/с)   │
│ (VRAM 5.2/8.0 GB)     │     └────────────────────────┘
└───────────────────────┘                  │
                                           ▼
                              < Синтаксис валиден? >──[нет]──→ ⚠️ Fallback на чистый шаблон
                                           │
                                         [да]
                                           ▼
                              ┌────────────────────────┐
                              │ 💾 Запись 3 файлов:    │
                              │ 1. types/domain.ts     │
                              │ 2. components/UI.tsx   │
                              │ 3. tests/smoke.test.ts │
                              └────────────────────────┘
                                           │
                                           ▼
                              ┌────────────────────────┐
                              │ 🚀 Переход к FEAT-026  │
                              │ (Развертывание и RAG)  │
                              └────────────────────────┘
```

---

## 4. Конструкция системного промпта для Qwen 2.5 Coder

Системный контекст формируется по строгой грамматике:
```text
<|im_start|>system
You are LocalGhost Staff Engineer generating starter domain logic for a new project.
Target Stack: {target_stack_title}
Guidelines:
1. Strict TypeScript (NEVER use 'any', always define clean interfaces).
2. Zero Untested Code: provide a working Vitest test file verifying the core logic.
3. Emit EXACTLY 3 files using this markdown separator format:
--- [FILE: relative/path/to/file.ext] ---
```code
...
```
Do not include conversational filler. Start directly with the first file.
<|im_end|>
<|im_start|>user
Project Task: {user_prompt}
<|im_end|>
<|im_start|>assistant
```

---

## 5. Схемы данных и контракты API (TypeScript / Zod)

```typescript
export interface KickstartTokenEvent {
  token: string;
  tokensGenerated: number;
  currentSpeedTokensPerSec: number;
  elapsedMs: number;
  vramUsedMb: number;
}

export interface GeneratedFileArtifact {
  relativePath: string;
  content: string;
  byteSize: number;
  fileType: 'types' | 'component' | 'test';
}

export interface KickstartResult {
  success: boolean;
  artifacts: GeneratedFileArtifact[];
  totalTokens: number;
  averageSpeedTokensPerSec: number;
  durationMs: number;
  fallbackToClean: boolean;
  errorMessage?: string;
}
```

---

## 6. Обработка ошибок и сценарии восстановления (Error Handling & Recovery)

| Инцидент | Причина | Поведение системы | Восстановление |
|:---|:---|:---|:---|
| `GPU_TIMEOUT` | Инференс длится $> 25$ с | Автоматический аборт процесса | Предложение: *«Создать чистый проект без AI»* |
| `PARSER_SYNTAX_ERROR` | Модель обрезала синтаксис закрывающих скобок | AST-парсер фиксирует ошибку разбора | Автоматическое исправление недостающих скобок либо откат к дефолтному компоненту |
| `USER_CANCELLED` | Пользователь нажал `[ ⏹️ Отменить ]` или `Esc` | Моментальный `AbortController.abort()` | Очистка временных буферов и возврат на шаг параметров |

---

## 7. Пограничные случаи (Edge Cases)

- **Кейс 1 (Слишком короткий промпт пользователя, например: «тест» или «сделай сайт»):** Система автоматически дополняет промпт стандартным бизнес-кейсом для выбранного стека, исключая генерацию пустых файлов.
- **Кейс 2 (Превышение лимита токенов 512):** Парсер проверяет, закрыты ли все 3 файла. Если файл теста не успел сгенерироваться до лимита, мастер автоматически подставляет эталонный smoke-тест из встроенного шаблона, сохраняя принцип Zero Untested Code.
- **Кейс 3 (Внезапная выгрузка Vulkan-драйвера TDR):** Rust перехватывает сбой соединения с `127.0.0.1:8080`, перезапускает sidecar через Win32 Job Object и предлагает создать чистый каркас без потери времени.
