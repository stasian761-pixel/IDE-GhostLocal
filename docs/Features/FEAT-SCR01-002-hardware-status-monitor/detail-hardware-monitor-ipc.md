# [FEAT-SCR01-002-SUB] Протокол IPC сайдкара и телеметрии железа

> Родительская фича: [← FEAT-SCR01-002: Аппаратный статус-монитор и автозагрузка AI](./README.md)

---

## 1. Назначение (Purpose)
Детальная техническая спецификация межпроцессного взаимодействия (IPC) между ядром Tauri v2 (Rust) и AI-сайдкаром `llama-server.exe` (Vulkan), расчет бюджета видеопамяти под AMD Radeon RX 580 (8 ГБ VRAM) и процессор Intel Xeon E5-2630 v4, а также контракты событий жизненного цикла модели для интерфейса [SCR-01](../../Screens/SCR-01-welcome-screen.md).

---

## 2. Входы и выходы (Inputs / Outputs)

- **Входные данные (Inputs):**
  - Системный опрос: Direct3D/Vulkan device ID (AMD Polaris 10/20, 8192 MB), счетчик физических ядер CPU (Xeon Broadwell, 10C/20T).
  - Путь к модели: `models/qwen2.5-coder-7b-instruct-q4_k_m.gguf` на локальном диске.
- **Выходные данные (Outputs):**
  - Поток событий `sidecar:layer_progress`: `{ currentLayer: number, totalLayers: number, percent: number }`.
  - Статус готовности `sidecar:status`: `{ state: 'ready' | 'loading' | 'missing_model' | 'vulkan_error', tokensPerSecond: number }`.
  - HTTP эндпоинт инференса: `http://127.0.0.1:8080/v1/chat/completions` (с заголовком Bearer Token).

---

## 3. Сквозной флоу и логика переходов (Flow & Transitions)

### Пошаговый сценарий автозагрузки:
1. **Старт IDE:** Входной супервизор процессов в Rust опрашивает железо через `sysinfo` и Vulkan loader.
2. **Проверка файла модели:** Проверяется наличие `.gguf` файла в каталоге `models/`.
3. **Запуск сайдкара:** Формируются аргументы `llama-server.exe`, процесс запускается с перенаправлением `stderr`.
4. **Парсинг логов загрузки:** Ядро Rust перехватывает строки вида `llama_model_load: offloaded 28/28 layers to GPU` (для Qwen 2.5 7B с 28 слоями) и эмитит событие `sidecar:layer_progress` в UI.
5. **Тест готовности (Health Check):** По завершении отправляется GET-запрос на `http://127.0.0.1:8080/health`. При коде 200 карточка в [SCR-01](../../Screens/SCR-01-welcome-screen.md) переходит в состояние `Success / Ready`.

### ASCII-диаграмма инициализации:
```text
┌───────────────────────┐
│ Запуск приложения     │
│ LocalGhost IDE        │
└───────────┬───────────┘
            │
            ▼
┌───────────────────────┐
│ ⚙ Скрининг GPU RX 580 │
│ и процессора Xeon     │
└───────────┬───────────┘
            │
            ▼
     < Модель найдена? >─────────[НЕТ]──────────→ ┌──────────────────────────┐
            │                                     │ Состояние Warning:       │
          [ДА]                                    │ «Модель отсутствует»     │
            │                                     │ Переход в SCR-11/SCR-03  │
            ▼                                     └──────────────────────────┘
┌───────────────────────┐
│ ⏳ Старт llama-server │
│ -ngl 99 (Vulkan 1.3)  │
└───────────┬───────────┘
            │
            ▼
┌───────────────────────┐
│ Перенос слоев в VRAM  │ ────→ [Событие sidecar:layer_progress] ──→ UI Прогресс-бар
│ (2–4 секунды)         │
└───────────┬───────────┘
            │
            ▼
     < HTTP 200 OK? >────────────[НЕТ]──────────→ ┌──────────────────────────┐
            │                                     │ Состояние Error:         │
          [ДА]                                    │ «Сбой инференса/Vulkan»  │
            │                                     └──────────────────────────┘
            ▼
┌───────────────────────┐
│ 🟢 Статус Ready       │
│ Скорость ~31.8 т/с    │
└───────────────────────┘
```

---

## 4. Специфичные бизнес-правила и алгоритмы (Detailed Rules)

### 4.1. Аргументы запуска `llama-server.exe` под AMD RX 580:
```bash
llama-server.exe \
  --model "./models/qwen2.5-coder-7b-instruct-q4_k_m.gguf" \
  --host 127.0.0.1 \
  --port 8080 \
  --n-gpu-layers 99 \
  --flash-attn \
  --ctx-size 16384 \
  --batch-size 512 \
  --ubatch-size 256 \
  --threads 8 \
  --threads-batch 8 \
  --cache-type-k q8_0 \
  --cache-type-v q8_0 \
  --api-key "<LOCAL_SECRET>" \
  --no-webui
```

### 4.2. Формула проверки безопасности VRAM (Защита от OOM):
$$\text{Free VRAM}_{\text{1080p}} = 8192 - \left( \text{DWM (500 MB)} + \text{Weights Q4\_K\_M (4400 MB)} + \text{KV-Cache 16k (1150 MB)} + \text{Vulkan Scratch (500 MB)} \right) = 8192 - 6550 = 1642\text{ MB} \ge 892\text{ MB}$$
$$\text{Free VRAM}_{\text{4K}} = 8192 - 6900 - 800\text{ (DWM)} = 492\text{ MB (Safe Threshold)}$$

---

## 5. Схемы данных и контракты API (API Contracts & Schemas)

### TypeScript DTO профиля железа:
```typescript
export interface HardwareProfile {
  gpu: {
    name: string;           // "AMD Radeon RX 580"
    vramTotalMb: number;    // 8192
    vramUsedMb: number;     // 5400
    driver: string;         // "Vulkan 1.3 / D3D12"
    isCompatible: boolean;  // true
  };
  cpu: {
    brand: string;          // "Intel Xeon E5-2630 v4"
    cores: number;          // 10
    threads: number;        // 20
    hasAvx2: boolean;       // true
  };
  ram: {
    totalMb: number;        // 24576
    usedMb: number;         // 4800
  };
  aiStatus: 'ready' | 'initializing' | 'missing_model' | 'vulkan_error';
  benchmarkTps: number;     // 31.8
}
```

### Контракт событий Tauri (Rust → Frontend):
```typescript
// Событие прогресса загрузки слоев в VRAM
export interface LayerProgressPayload {
  currentLayer: number; // 24
  totalLayers: number;   // 28 (строго 28 слоев у Qwen 2.5 Coder 7B)
  percent: number;       // 74
  vramAllocatedMb: number; // 3800
}
```

---

## 6. Обработка ошибок и сценарии восстановления (Error Handling & Recovery)

| Код / Тип ошибки | Причина возникновения | Реакция UI на экране SCR-01 | Сценарий восстановления |
|---|---|---|---|
| `ERR_MODEL_NOT_FOUND` | Файл модели отсутствует в каталоге `models/` | Желтый баннер с предупреждением | Кнопка «Каталог моделей ([SCR-11](../../Screens/SCR-11-model-hub.md))» для скачивания в 1 клик |
| `ERR_VULKAN_NOT_SUPPORTED` | Видеодрайвер AMD поврежден или без поддержки Vulkan 1.3 | Красный баннер ошибки | Предложение обновить драйвер AMD Adrenalin или временный переход на CPU AVX2 |
| `ERR_PORT_CONFLICT` | Локальный порт 8080 занят другим процессом | Автоматический подбор порта (8081..8089) | Сайдкар перезапускается на свободном порту без участия пользователя |
| `ERR_VRAM_OUT_OF_MEMORY` | Другое 3D-приложение заняло видеопамять RX 580 | Желтый алерт нехватки VRAM | Автоматическое снижение слоев оффлоада (`-ngl 22` из 28) с уведомлением |

---

## 7. Пограничные случаи (Edge Cases)

- **Кейс 1 (Параллельный запуск тяжелой игры):** Если во время работы IDE запущено другое приложение, захватившее VRAM, драйвер Vulkan может вернуть `VK_ERROR_OUT_OF_DEVICE_MEMORY`. Система перехватывает сигнал и безопасно перезапускает сайдкар с урезанным числом слоев в GPU.
- **Кейс 2 (Закрытие окна IDE во время загрузки слоев):** Обработчик события `tauri::WindowEvent::CloseRequested` мгновенно отправляет сигнал `SIGKILL` процессу `llama-server.exe`, не допуская утечки памяти VRAM.
