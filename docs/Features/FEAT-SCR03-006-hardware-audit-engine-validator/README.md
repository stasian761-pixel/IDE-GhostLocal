# [FEAT-SCR03-006] Аппаратный аудит и валидация Vulkan/Sidecar (Hardware Diagnostic & Engine Validator)

> **Статус / Status:** Approved for V1 MVP  
> **Навигационная цепочка:** [SCR-03: Мастер первичной настройки (Шаг 1 и 2)](../../Screens/SCR-03-setup-wizard-screen.md) → **FEAT-SCR03-006** → [FEAT-SCR03-007: Выбор модели](../FEAT-SCR03-007-model-selector-vram-calculator/README.md)  
> **Трассировка / Traceability:** REQ-WIZ-002 (Killer Feature #1 & #3) / [SCR-03](../../Screens/SCR-03-setup-wizard-screen.md) / [stack.md](../../Develop/Stack/stack.md)  

---

## 1. Концепция и ценность (Concept & Value Proposition — VKP & IFR)

* **Проблема рынка и пользователя (Market Problem):** Ручная диагностика совместимости видеодрайверов Vulkan 1.3, наборов инструкций процессора (AVX2), проверка портов и запуск бинарников llama.cpp занимает до 1–2 часов у неопытных пользователей и часто завершается фатальным крашем `VK_ERROR_DEVICE_LOST`.
* **Идеальный Конечный Результат (IFR / ИКР):** Система сама за <150 мс опрашивает аппаратный слой AMD RX 580 + Xeon E5 через Vulkan/D3D12, проверяет целостность сайдкара `llama-server.exe`, блокирует сокет `127.0.0.1:8080`, а при сбое драйвера в 1 клик предлагает переключение на CPU Fallback.

---

## 2. Связанные экраны (Screens)

- [SCR-03: Мастер первичной настройки](../../Screens/SCR-03-setup-wizard-screen.md) — отображение карточек результатов сканирования железа (Шаг 1) и статуса движка (Шаг 2), экраны восстановления.
- [SCR-05: Hardware Auto-Tuner](../../Screens/SCR-05-hardware-auto-tuner.md) — целевой экран для глубокой калибровки слоев и драйверов.
- [SCR-07: Настройки IDE](../../Screens/SCR-07-settings-modal.md) — аудит сокетов и параметров Air-Gapped Shield.

> 🚨 **Обязательное действие:** Открыть файл затронутого экрана [SCR-03: Setup Wizard](../../Screens/SCR-03-setup-wizard-screen.md) и убедиться в наличии обратной ссылки на FEAT-006 в секции связанных фич!

---

## 3. Пользовательские истории (User Stories)

> **As a** разработчик с видеокартой AMD RX 580 и Xeon E5,  
> **I want to** чтобы IDE автоматически определила видеокарту и процессор,  
> **So that** не настраивать вручную флаги компилятора, потоки и драйверы Vulkan.  

> **As a** инженер по безопасности,  
> **I want to** видеть статус сетевой изоляции сокета инференса (Air-Gapped Shield),  
> **So that** быть уверенным, что исходный код закрытого проекта физически не утечет в интернет.  

> **As a** пользователь со старым драйвером видеокарты,  
> **I want to** получить понятную подсказку при сбое Vulkan с возможностью работы на CPU,  
> **So that** не столкнуться с вылетом и продолжить разработку в режиме CPU Fallback.  

---

## 4. Критерии приемки (Acceptance Criteria)

- [ ] **AC-1 (Производительность / Скорость):** Аппаратный опрос видеокарты, процессора и памяти через нативные Rust API завершается за $\le 150$ мс.
- [ ] **AC-2 (100% Offline-First / Автономность):** Локальный сокет строго привязывается к `127.0.0.1:8080`; любые внешние соединения блокируются.
- [ ] **AC-3 (Корректность данных и дефолты):** AMD RX 580 идентифицируется с объемом 8192 МБ GDDR5; Xeon E5-2630 v4 получает 8 потоков под AI.
- [ ] **AC-4 (Идемпотентность и безопасность):** Проверяется физическое наличие бинарника `sidecar/llama-server.exe` и его SHA-256 хеш.
- [ ] **AC-5 (Обработка ошибок и Recovery):** При занятости порта `8080` выполняется автоперебор портов `8081`..`8089`; при сбое Vulkan предлагается CPU Fallback.

---

## 5. Состояния интерфейса (States Matrix)

- **Idle (Ожидание):** Отображение результатов сканирования с зелеными индикаторами `🟢 ПОДДЕРЖИВАЕТСЯ`.
- **Scanning (Сканирование):** Анимированный скелетон в карточках GPU/CPU в течение первых 100–150 мс.
- **Engine Ready (Движок готов):** `llama-server.exe` запущен в режиме ожидания на `127.0.0.1:8080`.
- **Port Conflict (Конфликт порта):** Кратковременное предупреждение и перепривязка к альтернативному порту.
- **Vulkan Error (Сбой драйвера):** Карточка ошибки `VK_ERROR_INCOMPATIBLE` с кнопкой «Включить CPU Fallback».
- **Missing Binary (Файл не найден):** Ошибка целостности пакета IDE с предложением восстановить бинарник.

---

## 6. Бизнес-правила и эргономика (Business Rules & Ergonomics)

1. **Запрет моков:** Запрещено использовать заглушки вместо реального опроса Direct3D 12 / Vulkan.
2. **Формула потоков:** `threads_ai = min(8, floor(physical_cores * 0.8))`. Для 10-ядерного Xeon E5-2630 v4 выделяется 8 потоков.
3. **Эргономика сообщений:** Ошибки Vulkan сопровождаются прямыми инструкциями по обновлению драйвера AMD Adrenalin.

> 📄 *Полная спецификация IPC-команд, алгоритма проверки сокетов и сценариев восстановления:* [→ detail-hardware-audit-engine.md](./detail-hardware-audit-engine.md)

---

## 7. Данные и API (API & Data Model)

| Действие | Метод / Операция | Эндпоинт / Таблица БД | Спецификация |
|---|---|---|---|
| Сканирование железа | Tauri Command `audit_system_hardware` | Rust Native Direct3D/Vulkan | [→ detail-hardware-audit-engine.md](./detail-hardware-audit-engine.md) |
| Проверка бинарника движка | Tauri Command `verify_sidecar_binary` | Rust File Check / SHA-256 | [→ detail-hardware-audit-engine.md](./detail-hardware-audit-engine.md) |
| Проверка сокета и файрвола | Tauri Command `check_local_socket` | Rust Net Listener (127.0.0.1) | [→ detail-hardware-audit-engine.md](./detail-hardware-audit-engine.md) |
| Переключение на CPU | Tauri Command `set_cpu_fallback_mode` | SQLite `app_settings` | [→ detail-hardware-audit-engine.md](./detail-hardware-audit-engine.md) |

---

## 8. Зависимости (Dependencies)

- **Требует наличия:** Tauri v2 Rust Backend, драйвер Vulkan / Direct3D 12, бинарный файл `sidecar/llama-server.exe`.
- **Влияет на:** [SCR-03](../../Screens/SCR-03-setup-wizard-screen.md) (Шаг 1 и 2), [FEAT-SCR03-005](../FEAT-SCR03-005-wizard-step-controller/README.md), [FEAT-SCR03-007](../FEAT-SCR03-007-model-selector-vram-calculator/README.md).

---

## 9. Открытые вопросы и предположения (Assumptions)

- ⚠ **Assumed:** В Windows 10/11 x64 чтение Vulkan ICD реестра производится через библиотеку `ash` / `vulkano` или нативный D3D12 DXGI.
- ❓ **Open Question:** Требуется ли в будущем поддерживать дискретные видеокарты Intel Arc или режим двух GPU.
