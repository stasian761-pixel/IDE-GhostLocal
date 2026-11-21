# [FEAT-SCR03-009] Генератор аппаратного профиля и финализатор старта (Hardware Profile Generator & Startup Finalizer)

> **Статус / Status:** Approved for V1 MVP  
> **Навигационная цепочка:** [FEAT-SCR03-008: Smoke-бенчмарк](../FEAT-SCR03-008-inference-smoke-benchmark/README.md) → **FEAT-009 (Шаг 5)** → [SCR-01](../../Screens/SCR-01-welcome-screen.md) / [SCR-02](../../Screens/SCR-02-main-workspace.md) / [SCR-13](../../Screens/SCR-13-project-wizard.md)  
> **Трассировка / Traceability:** REQ-WIZ-005 (Persistence & Finalization) / [SCR-03](../../Screens/SCR-03-setup-wizard-screen.md) / [stack.md](../../Develop/Stack/stack.md)  

---

## 1. Концепция и ценность (Concept & Value Proposition — VKP & IFR)

* **Проблема рынка и пользователя (Market Problem):** При каждом перезапуске IDE приложения тратят 5–15 секунд на повторное сканирование оборудования, опрос видеокарт и проверку библиотек, раздражая разработчика и замедляя вход в работу. Сбои записи конфигурации приводят к сбросу настроек.
* **Идеальный Конечный Результат (IFR / ИКР):** Атомарное сохранение проверенного профиля железа в `hardware_profile.json` и фиксация флага `wizard_completed = 1` в SQLite обеспечивают последующий холодный старт IDE менее чем за 300 мс без единого лишнего модального окна.

---

## 2. Связанные экраны (Screens)

- [SCR-03: Мастер первичной настройки](../../Screens/SCR-03-setup-wizard-screen.md) — финишная панель Шага 5, итоговая сводка и кнопки старта.
- [SCR-01: Экран приветствия](../../Screens/SCR-01-welcome-screen.md) — целевой экран при клике «Перейти на экран приветствия».
- [SCR-02: Главное рабочее пространство](../../Screens/SCR-02-main-workspace.md) — целевой экран при выборе «Сразу открыть папку с кодом».
- [SCR-13: Мастер создания проекта](../../Screens/SCR-13-project-wizard.md) — целевой экран при выборе «Создать по шаблону».
- [SCR-05: Hardware Auto-Tuner](../../Screens/SCR-05-hardware-auto-tuner.md) — переход для расширенного тюнинга.

> 🚨 **Обязательное действие:** Открыть файл затронутого экрана [SCR-03: Setup Wizard](../../Screens/SCR-03-setup-wizard-screen.md) и убедиться в наличии обратной ссылки на FEAT-009 в секции связанных фич!

---

## 3. Пользовательские истории (User Stories)

> **As a** разработчик, завершивший настройку,  
> **I want to** чтобы проверенный профиль железа сохранился на диске,  
> **So that** при каждом следующем запуске IDE стартовала за 300 мс без повторного скрининга.  

> **As a** инженер, стартующий рабочий день,  
> **I want to** видеть итоговую сводку: видеокарту RX 580, модель Qwen 2.5 7B и статус щита,  
> **So that** убедиться, что система работает на максимальной скорости и в 100% приватности.  

> **As a** программист, выбирающий формат работы,  
> **I want to** выбрать, куда перейти: в лаунчер [SCR-01], в рабочую папку [SCR-02] или в визард [SCR-13],  
> **So that** приступить к написанию кода наиболее удобным для меня способом.  

---

## 4. Критерии приемки (Acceptance Criteria)

- [ ] **AC-1 (Производительность / Скорость):** Запись профиля в JSON и фиксация в SQLite занимает $\le 25$ мс.
- [ ] **AC-2 (100% Offline-First / Автономность):** Все файлы профиля сохраняются локально в `%APPDATA%/LocalGhost/`.
- [ ] **AC-3 (Корректность данных и дефолты):** В базу записывается `wizard_completed = 1`; финишная карточка отображает RX 580, модель 7B, 8 потоков Xeon и Shield 100% Local.
- [ ] **AC-4 (Идемпотентность и безопасность):** Профиль сохраняется атомарно через запись в `.tmp` с последующим системным `rename`.
- [ ] **AC-5 (Обработка ошибок и Recovery):** При ошибке прав доступа к `%APPDATA%` активируется fallback в локальную папку приложения с уведомлением.

---

## 5. Состояния интерфейса (States Matrix)

- **Idle / Summary Ready (Итоги готовы):** Карточка конфигурации отображена, кнопки перехода активны.
- **Saving (Сохранение):** Фоновая запись JSON и транзакция SQLite (<25 мс).
- **Navigation In Progress (Переход):** Окно визарда плавно закрывается, активируется целевой экран.
- **Save Error (Ошибка записи):** Плашка ошибки прав доступа с возможностью альтернативного сохранения.

---

## 6. Бизнес-правила и эргономика (Business Rules & Ergonomics)

1. **Единый источник истины:** Файл `hardware_profile.json` является Single Source of Truth для запуска `llama-server.exe` при старте IDE.
2. **Защита от повторных показов:** Значение `wizard_completed = 1` предотвращает повторный показ визарда при штатной работе.
3. **Эргономика кнопок старта:** Главная кнопка `[ 🚀 Перейти на экран приветствия ]` имеет высоту 48 px с акцентным стилем.

> 📄 *Полная спецификация JSON-схемы профиля, механизма атомарной записи и диспетчера роутинга:* [→ detail-hardware-profile-persistence.md](./detail-hardware-profile-persistence.md)

---

## 7. Данные и API (API & Data Model)

| Действие | Метод / Операция | Эндпоинт / Таблица БД | Спецификация |
|---|---|---|---|
| Атомарная запись профиля | Tauri Command `save_hardware_profile` | Диск `%APPDATA%/LocalGhost/` | [→ detail-hardware-profile-persistence.md](./detail-hardware-profile-persistence.md) |
| Фиксация флага завершения | SQLite `UPDATE app_settings` | Таблица `app_settings` | [→ detail-hardware-profile-persistence.md](./detail-hardware-profile-persistence.md) |
| Открытие проводника для проекта | Tauri Dialog API `dialog.open` | Проводник Windows | [→ detail-hardware-profile-persistence.md](./detail-hardware-profile-persistence.md) |
| Маршрутизация на экраны | React Router / Tauri Window Event | `router.navigate()` | [→ detail-hardware-profile-persistence.md](./detail-hardware-profile-persistence.md) |

---

## 8. Зависимости (Dependencies)

- **Требует наличия:** Результаты работы всех предшествующих фичей ([FEAT-SCR03-005](../FEAT-SCR03-005-wizard-step-controller/README.md), [FEAT-SCR03-006](../FEAT-SCR03-006-hardware-audit-engine-validator/README.md), [FEAT-SCR03-007](../FEAT-SCR03-007-model-selector-vram-calculator/README.md), [FEAT-SCR03-008](../FEAT-SCR03-008-inference-smoke-benchmark/README.md)).
- **Влияет на:** [SCR-03](../../Screens/SCR-03-setup-wizard-screen.md) (закрытие мастера), [SCR-01](../../Screens/SCR-01-welcome-screen.md), [SCR-02](../../Screens/SCR-02-main-workspace.md), [SCR-13](../../Screens/SCR-13-project-wizard.md).

---

## 9. Открытые вопросы и предположения (Assumptions)

- ⚠ **Assumed:** Папка профиля создается автоматически через `std::fs::create_dir_all` в стандартной директории `%APPDATA%/LocalGhost`.
- ❓ **Open Question:** Требуется ли функция экспорта профиля в `.zip` для службы поддержки при нестандартных конфигурациях.
