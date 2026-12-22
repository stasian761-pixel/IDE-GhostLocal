---
name: qa-devtools-screenshot
description: >-
  Полный протокол Senior QA анализа скриншотов любой сложности (Chrome/Edge/Firefox DevTools Console,
  Network, Elements, стек-трейсы, UI-ошибки) с 4-корзинным триажем, защитой от типовых ловушек
  интерпретации и строгим запретом галлюцинаций URL/релизов. Команды вызова: /qa-screen, /devtools-qa.
---

# Навык: Senior QA-триаж скриншотов DevTools, стек-трейсов и UI-ошибок

> **Команды вызова:** `/qa-screen`, `/devtools-qa`  
> **Оффлайн-движок OCR:** [smart_screenshot_ocr.py](file:///scripts/ocr/smart_screenshot_ocr.py)  
> **Инвариант:** 100% фактологичность по распознанным строкам — ноль выдуманных URL, репозиториев и «лимитов браузера».

---

## Когда активировать

- Пользователь прислал скриншот **DevTools Console** (Chrome / Edge / Firefox / Safari).
- Пользователь прислал скриншот **DevTools Network**, **Elements**, **Sources** или **Application**.
- Пользователь прислал скриншот стек-трейса (JS/TS, Rust, Python, Java, C++), логов терминала или UI-ошибки.
- В прикреплённом OCR-блоке присутствует заголовок `[ТИП СКРИНШОТА: DevTools Console ...]` или `[ТИП СКРИНШОТА: DevTools Network ...]`.

---

## 4 корзины QA-триажа (обязательная классификация)

Разноси **каждую** распознанную строку строго по 4 корзинам. Никогда не сваливай сторонние трекеры и шум расширений в одну кучу с багами сайта!

| Корзина | Приоритет | Что сюда попадает | Примеры маркеров |
| :--- | :--- | :--- | :--- |
| **1. 1st-Party Bugs (Реальные баги сайта/приложения)** | **P0–P1** | Исключения в собственном коде страницы/приложения с реальным стек-трейсом, падающие обработчики, отсутствующие обязательные скрипты/модалки. | `Uncaught TypeError: Cannot read properties of undefined` со стеком в собственном бандле (`app.js`, `st-site-cx.min.js`, `jquery`), `Attempted to show "Info Modal" ... can not be shown`, `satellite variable is undefined` (сломанная интеграция DTM на сайте). |
| **2. Browser & Extensions Noise (Шум браузера и расширений)** | **P3 / Ignore** | Ошибки расширений Chrome/Edge, вмешательства браузера (font fallback), предупреждения устаревших политик. | `Unchecked runtime.lastError: The message port closed before a response was received`, `Extension context invalidated`, `[Intervention] Slow network is detected... Fallback font will be used`, `chrome-extension://...`. |
| **3. 3rd-Party Trackers & Ads (Сторонние трекеры и реклама)** | **P2 / Separate** | Падения внутри рекламных пикселей, тег-менеджеров, аналитики и заблокированных iframe. | `gtm.js`, `js?id=AW-...` / `js?id=A-...`, `fbevents.js`, `s.company-target.com`, `di.js`, `doubleclick`, `yandex`, `mc.yandex.ru`, `Blocked script execution ... sandboxed ... allow-scripts`, `Permissions policy violation: unload`. |
| **4. Info / Diagnostic Logs (Информационные логи)** | **Info** | Телеметрия производительности, тайминги инициализации таблиц/компонентов, обычные `console.log`. | `took 0.29... milliseconds`, `TableInit: 52.5ms`, `checkDynamicIncludeCompleted`. |

---

## Типовые ловушки интерпретации (КАТЕГОРИЧЕСКИ НЕ ПУТАТЬ!)

1. **Правая колонка `[source: ...]` — это НЕ скачиваемый файл!**
   - В DevTools Console справа выводится **имя документа/URL текущей страницы** и номер строки (например, `[source: STM32CubeIDE-1.9.0.tar.gz:325]` означает страницу/маршрут, в URL которой фигурирует `STM32CubeIDE-1.9.0.tar.gz`, строка `325` встроенного `<script>`, а **НЕ** «ошибку скачивания архива tar.gz»!).
2. **`[Intervention] Slow network is detected... Fallback font will be used`**
   - Это штатное вмешательство Chromium для **веб-шрифтов** (`home-only-fonts`, `font-awesome`): браузер временно рисует системный шрифт, пока грузится `.woff2`.
   - Это **НЕ** «лимит скорости Chrome» и **НЕ** «обрыв загрузки файла».
3. **`Unchecked runtime.lastError: The message port closed before a response was received`**
   - Почти всегда вызывается **установленным расширением браузера** (AdBlock, переводчик, менеджер паролей), а не кодом самого сайта.
4. **`Uncaught TypeError: Promise.allSettled is not a function`**
   - Появляется в **устаревшем браузере / старом WebView / старом Chromium (< 76)** либо при сломанном полифилле `Promise`.
   - Если эта ошибка падает в `gtm.js`, `js?id=AW-...`, `fbevents.js` — это сигнал о старом движке браузера, на котором ломаются современные 3rd-party скрипты (не путать с 1st-party логикой, но обязательно указать версию браузера как корневую причину!).
5. **`Blocked script execution in ... because the document's frame is sandboxed and the 'allow-scripts' permission is not set`**
   - Штатная защита `sandbox` на рекламном/трекинговом `<iframe>` (`s.company-target.com/s/sync?exc=lr`). Сайт или блокировщик намеренно ограничил iframe.
6. **`[Violation] Permissions policy violation: unload is not allowed in this document`**
   - Современный Chromium запрещает/предупреждает об использовании устаревшего события `unload` в сторонних скриптах (`di.js` и аналоги). Это не падение бизнес-логики.

---

## Строгий запрет галлюцинаций (Zero Hallucination)

- **ЗАПРЕЩЕНО** выдумывать несуществующие URL, GitHub-релизы, репозитории (например, `github.com/STMicroelectronics/...`), зеркала скачивания или «официальные ссылки», которых нет на скриншоте.
- **ЗАПРЕЩЕНО** придумывать несуществующие ограничения браузера («лимит скорости Chrome», «Chrome блокирует файлы > 500 МБ»).
- **ЗАПРЕЩЕНО** цитировать строки, которых нет в OCR-выводе. Если фрагмент пути обрезан многоточием (`me..`, `ef508...`), так и пиши — не додумывай недостающие символы.
- При сомнении в причине — честно укажи, какие данные нужны дополнительно (вкладка **Network → Status/Response**, версия браузера, шаги воспроизведения).

---

## Шаблон вывода Senior QA баг-репорта

```markdown
### Сводка скриншота
- **Тип:** DevTools Console / Network / Stack Trace / UI
- **Статистика строк:** ERROR: X | WARN: Y | INFO: Z
- **Главный вывод (Root Cause):** 1–2 предложения по сути.

### 1. 1st-Party баги сайта/приложения (требуют фикса)
- **[P1] <Краткое название ошибки>**
  - **Источник:** `[source: ...]` + стек-трейс (точные строки из OCR)
  - **Причина:** <конкретная техническая причина без домыслов>
  - **Что проверить / как починить:** <конкретное действие>

### 2. 3rd-Party трекеры и реклама (отдельно от багов сайта)
- `<script>` — <ошибка и причина (например, старый браузер без `Promise.allSettled` или sandboxed iframe)>

### 3. Шум браузера и расширений (не баг сайта)
- `runtime.lastError` / `[Intervention] Fallback font` / `Permissions-Policy: unload` — краткое пояснение.

### 4. Информационные логи (INFO)
- Краткий итог таймингов/диагностики (если релевантно).

### Что запросить для окончательной локализации (если нужно)
1. Версия браузера (`chrome://version`) и воспроизводится ли в режиме Инкогнито без расширений.
2. Вкладка **Network** (фильтры `Fetch/XHR` и `Status >= 400`).
```
