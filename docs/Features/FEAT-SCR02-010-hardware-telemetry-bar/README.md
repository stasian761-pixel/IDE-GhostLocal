# [FEAT-SCR02-010] Аппаратный статус-бар и телеметрия инференса (Hardware Telemetry & Workspace Status Bar)

> **Статус / Status:** Approved for V1 MVP  
> **Навигационная цепочка:** [FEAT-SCR02-009: On-Demand Terminal](../FEAT-SCR02-009-on-demand-pty-terminal/README.md) → **FEAT-SCR02-010** → [SCR-05: Hardware Auto-Tuner](../../Screens/SCR-05-hardware-auto-tuner.md)  
> **Трассировка / Traceability:** REQ-HW-002 (Killer Feature #1 & #3) / [SCR-02](../../Screens/SCR-02-main-workspace.md) / [stack.md](../../Develop/Stack/stack.md)  

---

## 1. Концепция и ценность (Concept & Value Proposition — VKP & IFR)

* **Проблема рынка и пользователя (Market Problem):** Разработчики, запускающие локальные LLM, находятся в неведении о текущем расходе VRAM, температуре GPU и реальной скорости инференса, что приводит к внезапным зависаниям ОС при нехватке памяти для Windows DWM или скрытым просадкам генерации.
* **Идеальный Конечный Результат (IFR / ИКР):** Компактная строка состояния (26 px) с практически нулевой нагрузкой на процессор (<0.2% CPU) непрерывно транслирует телеметрию VRAM RX 580, скорость генерации (т/с), статус сетевой изоляции Shield, ветку Git и параметры каретки, предоставляя переход к калибровке железа в 1 клик.

---

## 2. Связанные экраны (Screens)

- [SCR-02: Главное рабочее пространство IDE](../../Screens/SCR-02-main-workspace.md) — постоянная нижняя строка состояния (раздел 2, 3.1).
- [SCR-05: Hardware Auto-Tuner](../../Screens/SCR-05-hardware-auto-tuner.md) — целевой экран при клике на виджет GPU/VRAM.
- [SCR-09: Панель контроля версий Git](../../Screens/SCR-09-git-gui-panel.md) — целевой экран при клике на имя ветки `🌿 main*`.
- [SCR-11: Каталог моделей Model Hub](../../Screens/SCR-11-model-hub.md) — целевой экран при клике на имя активной модели.

> 🚨 **Обязательное действие:** Открыть файл затронутого экрана [SCR-02: Main Workspace](../../Screens/SCR-02-main-workspace.md) и убедиться в наличии обратной ссылки на FEAT-010 в секции связанных фич!

---

## 3. Пользовательские истории (User Stories)

> **As a** разработчик с видеокартой AMD RX 580 (8 ГБ),  
> **I want to** постоянно видеть загрузку VRAM и скорость токенов/сек в статус-баре,  
> **So that** контролировать стабильность модели и предотвращать сбои Out-of-Memory.  

> **As a** инженер, настраивающий инференс,  
> **I want to** кликать на виджет VRAM для перехода в Hardware Auto-Tuner ([SCR-05]),  
> **So that** мгновенно скорректировать квантование KV-кэша или оффлоад слоев.  

> **As a** разработчик под NDA,  
> **I want to** видеть постоянный бейдж `🛡️ Shield: 100% Local`,  
> **So that** сохранять абсолютную уверенность в отсутствии сетевых утечек.  

---

## 4. Критерии приемки (Acceptance Criteria)

- [ ] **AC-1 (Производительность / Скорость):** Опрос метрик GPU VRAM и ОЗУ через Rust-крейт `sysinfo` раз в 1 сек создает нагрузку на CPU $\le 0.2\%$.
- [ ] **AC-2 (100% Offline-First / Автономность):** Индикатор сетевого экрана `Shield: 100% Local` валидирует отсутствие внешних сетевых сокетов на уровне ядра.
- [ ] **AC-3 (Корректность данных и дефолты):** Статус-бар занимает фиксированную высоту 26 px внизу окна и отображает: `GPU VRAM`, `Скорость t/s`, `Модель`, `Git-ветка`, `Ln/Col`.
- [ ] **AC-4 (Идемпотентность и безопасность):** Координаты курсора (`Ln 14, Col 22`) и язык (`TypeScript`) обновляются с задержкой $\le 16$ мс при навигации в Monaco.
- [ ] **AC-5 (Обработка ошибок и Recovery):** При приближении расхода VRAM к критической отметке (>7000 МБ для 1080p / >6600 МБ для 4K) виджет меняет цвет на янтарный с подсказкой очистки кэша.

---

## 5. Состояния интерфейса (States Matrix)

- **Ready (Норма / Готов):** Зеленый маркер `🟢 Ready`, нагрузка VRAM 5.0–6.8 ГБ, сеть изолирована.
- **Generating (Генерация):** Анимированный бейдж `⚡ 33.1 t/s`, подсчет скорости в реальном времени.
- **VRAM Warning (Предупреждение):** Янтарный бейдж `⚠️ VRAM High` (>7000 МБ 1080p / >6600 МБ 4K), рекомендация очистить кэш.
- **Engine Offline (Сбой sidecar):** Красный маркер `🔴 AI Engine Offline`, кнопка перезапуска процесса.
- **Indexing RAG (Индексация):** Иконка `🧠 Indexing (42%)` при фоновой векторизации через `sqlite-vec`.

---

## 6. Бизнес-правила и эргономика (Business Rules & Ergonomics)

1. **Изоляция UI-потока:** Опрос метрик железа выполняется исключительно в асинхронном Rust-таймере без микрофризов редактора.
2. **Сглаживание скорости:** Скорость токенов/сек (`t/s`) усредняется по экспоненциальному скользящему среднему (EMA, окно 5 ответов).
3. **Эргономика кликов:** Все виджеты статус-бара интерактивны с откликом на клик $\le 16$ мс.

> 📄 *Полная спецификация периодического IPC-таймера, структуры телеметрии и клик-хэндлеров:* [→ detail-hardware-telemetry-bar.md](./detail-hardware-telemetry-bar.md)

---

## 7. Данные и API (API & Data Model)

| Действие | Метод / Операция | Эндпоинт / Событие Tauri | Спецификация |
|---|---|---|---|
| Подписка на телеметрию железа | Tauri Event `telemetry:hardware-tick` | Payload `{ vramUsed, vramTotal, tps }` | [→ detail-hardware-telemetry-bar.md](./detail-hardware-telemetry-bar.md) |
| Запрос ручного замера | Tauri Command `poll_hardware_metrics` | Rust `sysinfo` + Vulkan query | [→ detail-hardware-telemetry-bar.md](./detail-hardware-telemetry-bar.md) |
| Перезапуск sidecar llama-server | Tauri Command `restart_llama_sidecar` | Rust process supervisor | [→ detail-hardware-telemetry-bar.md](./detail-hardware-telemetry-bar.md) |

---

## 8. Зависимости (Dependencies)

- **Требует наличия:** Диспетчер процессов Tauri Rust, Vulkan runtime для AMD RX 580, редактор Monaco [FEAT-SCR02-005](../FEAT-SCR02-005-monaco-workspace-editor/README.md).
- **Влияет на:** [SCR-05: Hardware Auto-Tuner](../../Screens/SCR-05-hardware-auto-tuner.md), [SCR-09: Git](../../Screens/SCR-09-git-gui-panel.md), [SCR-11: Model Hub](../../Screens/SCR-11-model-hub.md).

---

## 9. Открытые вопросы и предположения (Assumptions)

- ⚠ **Assumed:** Получение метрик VRAM через вызовы Direct3D / Vulkan не создает задержек в графическом пайплайне видеокарты.
- ❓ **Open Question:** Нужен ли в v2 миниатюрный sparkline-график скорости инференса прямо внутри статус-бара.
