# [FEAT-SCR01-002] Аппаратный статус-монитор и автозагрузка AI (Hardware Status & Model Autoloader)

> **Статус / Status:** ✅ DEV_VERIFIED (Live PDH VRAM + sysinfo CPU/RAM Polling + Zero-Click Auto-Bootstrap)  
> **Навигационная цепочка:** [SCR-01: Welcome Screen](../../Screens/SCR-01-welcome-screen.md) → **FEAT-SCR01-002** → [SCR-05: Hardware Auto-Tuner](../../Screens/SCR-05-hardware-auto-tuner.md)  
> **Трассировка / Traceability:** REQ-HW-001 (Killer Feature #1: Hardware Auto-Tuner) / [SCR-01](../../Screens/SCR-01-welcome-screen.md) / [stack.md](../../Develop/Stack/stack.md)  

---

## 1. Концепция и ценность (Concept & Value Proposition — VKP & IFR)

* **Проблема рынка и пользователя (Market Problem):** В 85% локальных AI-инструментов (Ollama, LM Studio) пользователь сталкивается с «черным ящиком»: неизвестно, поместилась ли модель в GPU, почему скорость упала до 2 токенов/сек (вытеснение в системную RAM) или почему произошел Out-Of-Memory краш. На AMD Radeon RX 580 (8 ГБ) ручная настройка слоев и флагов Vulkan отнимает часы и приводит к вылетам Windows DWM.
* **Идеальный Конечный Результат (IFR / ИКР):** Система сама при старте IDE за <100 мс опрашивает AMD RX 580 и Xeon AVX2, поднимает фоновый `llama-server.exe` со 100% оффлоадом в VRAM (`-ngl 99`), прогресс-баром слоев и обеспечивает скорость 25–35 токенов/сек с нулевыми ручными настройками.

---

## 2. Связанные экраны (Screens)

- [SCR-01: Экран приветствия и запуска проектов](../../Screens/SCR-01-welcome-screen.md) — аппаратная карточка готовности, шкала VRAM, прогресс-бар слоев весов.
- [SCR-05: Hardware Auto-Tuner](../../Screens/SCR-05-hardware-auto-tuner.md) — детальное ручное профилирование и стресс-бенчмарк.
- [SCR-11: Каталог и загрузчик моделей](../../Screens/SCR-11-model-hub.md) — целевой экран при отсутствии локального GGUF.
- [SCR-03: Мастер первичной настройки](../../Screens/SCR-03-setup-wizard-screen.md) — восстановление при сбое драйвера Vulkan или первом запуске.

> 🚨 **Обязательное действие:** Открыть файл затронутого экрана [SCR-01: Welcome Screen](../../Screens/SCR-01-welcome-screen.md) и убедиться в наличии обратной ссылки на FEAT-002 в секции связанных фич!

---

## 3. Пользовательские истории (User Stories)

> **As a** разработчик на десктопе с AMD RX 580,  
> **I want to** видеть загрузку VRAM и статус AI-движка до открытия проекта,  
> **So that** знать, что локальный AI-ассистент готов к работе на полной скорости (30+ т/с) без задержек.  

> **As a** пользователь при холодном старте IDE,  
> **I want to** наблюдать прогресс загрузки слоев нейросети в VRAM,  
> **So that** точно понимать, сколько времени займет инициализация весов (2–4 секунды).  

> **As a** разработчик при отсутствии модели на диске,  
> **I want to** получить понятный желтый баннер с кнопкой скачивания в 1 клик,  
> **So that** не разбираться в консольных логах, а быстро загрузить рекомендованный Qwen 2.5 Coder.  

---

## 4. Критерии приемки (Acceptance Criteria)

- [x] **AC-1 (Производительность / Скорость):** Опрос параметров GPU RX 580 (реальная занятая видеопамять через Windows PDH `\GPU Adapter Memory(*)\Dedicated Usage`) и CPU/RAM (`sysinfo::System`) выполняется за $\le 100$ мс с живым обновлением раз в 2.5 с без блокировки UI-потока.
- [x] **AC-2 (100% Offline-First / Автономность):** Процесс `llama-server.exe` стартует автоматически (`auto_bootstrap_active_model`) на loopback `127.0.0.1` со 100% изоляцией от интернета.
- [x] **AC-3 (Корректность данных и гибридный дефолт):** Для 7B Q4 моделей выставляется 100% оффлоад в GPU, а для крупных моделей (`Qwen3-8B-Q8_0.gguf`, `14B`) `compute_safe_hybrid_gpu_layers()` автоматически вычисляет безопасный гибридный GPU+CPU оффлоад с резервом 1300 МБ под KV-кэш `q8_0`.
- [x] **AC-4 (Идемпотентность и безопасность):** Дочерний процесс sidecar принудительно завершается через Win32 JobObject при закрытии IDE, исключая утечки VRAM и зомби-процессы.
- [x] **AC-5 (Обработка ошибок и Recovery):** При сбое драйвера Vulkan активируется переход в CPU Fallback (AVX2), а при отсутствии весов — баннер перехода в [SCR-11](../../Screens/SCR-11-model-hub.md).

---

## 5. Состояния интерфейса (States Matrix)

- **Idle:** Данные железа получены, сайдкар работает, веса модели готовы к приему промптов.
- **Loading (Initializing):** Сайдкар переносит веса с диска в VRAM (прогресс-бар слоев 0..28).
- **Success / Ready:** 100% слоев в GPU, тестовый замер пройден (зеленый маркер `🟢 Готов`).
- **Warning (Missing Model):** Файл `.gguf` не найден — желтый баннер с переходом в [SCR-11](../../Screens/SCR-11-model-hub.md).
- **Error (Vulkan / Crash):** Сбой драйвера Vulkan — красный алерт с кнопкой перезапуска или перехода на CPU.
- **Empty:** Дискретный GPU не обнаружен — предложение работы на процессоре Xeon (AVX2).

---

## 6. Бизнес-правила и эргономика (Business Rules & Ergonomics)

1. **Резерв VRAM:** Для AMD RX 580 (8192 МБ) резерв свободной VRAM должен составлять $\ge 500$ МБ для предотвращения краша Windows DWM.
2. **Оффлоад слоев:** Для `Qwen2.5-Coder-7B (Q4_K_M)` автоматически фиксируется `-ngl 99` (все 28 слоев в GPU).
3. **Эргономика статуса:** Виджет VRAM кликабелен по всей площади карточки с визуальным эффектом нажатия и хоткеем перехода в Auto-Tuner.

> 📄 *Полная спецификация IPC-протокола, телеметрии железа и сценариев восстановления:* [→ detail-hardware-monitor-ipc.md](./detail-hardware-monitor-ipc.md)

---

## 7. Данные и API (API & Data Model)

| Действие | Метод / Операция | Эндпоинт / Источник | Спецификация |
|---|---|---|---|
| Опрос железа | Tauri Command `get_hardware_profile` | Rust `sysinfo` + Vulkan API | [→ detail-hardware-monitor-ipc.md](./detail-hardware-monitor-ipc.md) |
| Статус сайдкара | Tauri Event `sidecar:status_changed` | Process Supervisor (Rust) | [→ detail-hardware-monitor-ipc.md](./detail-hardware-monitor-ipc.md) |
| Загрузка слоев | Tauri Event `sidecar:layer_progress` | llama-server stderr stream | [→ detail-hardware-monitor-ipc.md](./detail-hardware-monitor-ipc.md) |
| Проверка готовности | GET `/health` | `http://127.0.0.1:8080/health` | [→ detail-hardware-monitor-ipc.md](./detail-hardware-monitor-ipc.md) |

---

## 8. Зависимости (Dependencies)

- **Требует наличия:** Дочерний процесс `llama-server.exe` (Vulkan), драйвер AMD Adrenalin (Vulkan 1.3), Rust crate `sysinfo`.
- **Влияет на:** [SCR-01](../../Screens/SCR-01-welcome-screen.md) (статус-карточка), [SCR-02](../../Screens/SCR-02-main-workspace.md) (доступность генерации кода), [SCR-05](../../Screens/SCR-05-hardware-auto-tuner.md).

---

## 9. Открытые вопросы и предположения (Assumptions)

- ⚠ **Assumed:** При аварийном падении Vulkan-драйвера система предлагает автоматический откат (fallback) на AVX2 процессора Xeon (скорость 4–6 т/с).
- ❓ **Open Question:** Требуется ли в v2 опция автовыгрузки модели из VRAM при 15 минутах бездействия для экономии электроэнергии.
