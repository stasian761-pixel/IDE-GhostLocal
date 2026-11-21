# Регламент 13: Цикломатическая сложность, длина функций и когнитивная нагрузка

> **Статус:** ✅ Обязательный нормативный стандарт (Road Map 3.0 / Gate C1–C2)  
> **Проект:** LocalGhost IDE — 100% Offline-First AI-IDE  
> **Раздел:** `Rules/` — Нормативные регламенты проекта  
> **Назначение:** Предотвращение появления нечитаемого, хрупкого и перегруженного «спагетти-кода». Установление жестких лимитов на цикломатическую сложность ($CC$), глубину вложенности ветвлений, длину функций и количество аргументов в коде фронтенда (TypeScript 5.x) и ядра (Rust 1.82+).  
> **Смежные документы:**  
> - 📜 [04-code-quality-typescript-rust-rules.md](file:///k:/New%20project%20IDE/Rules/04-code-quality-typescript-rust-rules.md) — Стандарты качества кода  
> - 📜 [07-dry-code-reuse-rules.md](file:///k:/New%20project%20IDE/Rules/07-dry-code-reuse-rules.md) — Принцип DRY и баланс с KISS/AHA  
> - 📜 [08-subagent-pipeline-rules.md](file:///k:/New%20project%20IDE/Rules/08-subagent-pipeline-rules.md) — Конвейер «Кодер → Ревьюер»  
> - 🔍 [Subagents/reviewer.md](file:///k:/New%20project%20IDE/Subagents/reviewer.md) — Инструкция субагента-ревьюера  
> - 💻 [Subagents/coder.md](file:///k:/New%20project%20IDE/Subagents/coder.md) — Инструкция субагента-кодера  

---

## 1. Фундаментальный принцип

Сложный код — источник скрытых регрессий и непреодолимый барьер для аудита локальными моделями инференса (Qwen2.5-Coder 7B). В **LocalGhost IDE** действует правило:  
**Каждая функция обязана решать ровно одну задачу (Single Responsibility), быть визуально обозримой на одном экране и обладать минимальной когнитивной нагрузкой.**

Любая функция, нарушающая лимиты сложности, получает статус **BLOCKER** при ревью и отправляется на декомпозицию.

---

## 2. Нормативные лимиты сложности

| Метрика | Допустимый порог (OK) | Предупреждение (Warn) | Блокирующий лимит (BLOCKER) | Инструмент контроля |
| :--- | :---: | :---: | :---: | :--- |
| **Цикломатическая сложность ($CC$)** | $CC \le 8$ | $9 \le CC \le 12$ | **$CC > 12$** | Biome / Clippy `cognitive_complexity` |
| **Длина тела функции** | $\le 30$ строк | $31 - 50$ строк | **$> 50$ строк** | Статический анализ AST |
| **Глубина вложенности блоков** | $\le 2$ уровней | $3$ уровня | **$> 3$ уровней** | Biome / Clippy `collapsible_if` |
| **Позиционные параметры функции** | $\le 3$ параметров | $4$ параметра | **$> 4$ параметров** | TypeScript компилятор / Clippy `too_many_arguments` |
| **Вложенные тернарные операторы** | $0$ (запрещены) | — | **Любой вложенный `? :`** | Biome `noNestedTernary` |

---

## 3. Стандарты для фронтенда (TypeScript 5.x / React 19)

### 3.1. Защитные условия и ранний возврат (Guard Clauses & Early Return)
Категорически запрещена пирамидальная вложенность `if`:
```typescript
// ❌ АНТИПАТТЕРН (Глубина вложенности 4, CC = 6, спагетти):
function processItem(item?: Item) {
  if (item) {
    if (item.isActive) {
      if (item.data) {
        if (!item.data.isLocked) {
          save(item.data);
        }
      }
    }
  }
}

// ✅ НОРМАТИВНЫЙ СТАНДАРТ (Early Return, вложенность 1, CC = 4):
function processItem(item?: Item): void {
  if (!item || !item.isActive || !item.data || item.data.isLocked) {
    return;
  }
  save(item.data);
}
```

### 3.2. Декомпозиция React-компонентов
1. **Тело React-компонента:** $\le 60$ строк JSX/TSX.
2. Если компонент содержит сложные вычисления или работу со стейтом — логика выносится в **пользовательский хук** (`useWorkspaceLayout`, `useDiffReview`).
3. Подкомпоненты (тулбары, списки элементов, модальные карточки) выносятся в отдельные изолированные файлы в директории `components/`.
4. Запрещено создание компонентов внутри компонентов (`const Child = () => ...` внутри родительского рендера).

### 3.3. Объектные параметры (Options Pattern)
Если функции требуется передать больше 3 аргументов — они обязаны упаковываться в типизированный интерфейс:
```typescript
// ❌ ЗАПРЕЩЕНО:
function openEditor(filePath: string, readOnly: boolean, line: number, column: number, preserveFocus: boolean) {}

// ✅ ОБЯЗАТЕЛЬНО:
interface OpenEditorOptions {
  filePath: string;
  readOnly?: boolean;
  initialPosition?: { line: number; column: number };
  preserveFocus?: boolean;
}
function openEditor(options: OpenEditorOptions): void {}
```

---

## 4. Стандарты для ядра Rust (Rust 1.82+ / Tauri v2)

### 4.1. Обработка ошибок через `?` вместо вложенных `match`
Запрещены многоэтажные `match` и `if let` для проброса ошибок:
```rust
// ❌ АНТИПАТТЕРН:
fn read_checkpoint(path: &Path) -> Result<Checkpoint, AppError> {
    match fs::read_to_string(path) {
        Ok(content) => match serde_json::from_str(&content) {
            Ok(cp) => Ok(cp),
            Err(e) => Err(AppError::Parse(e)),
        },
        Err(e) => Err(AppError::Io(e)),
    }
}

// ✅ НОРМАТИВНЫЙ СТАНДАРТ (Operator `?`, чистый поток):
fn read_checkpoint(path: &Path) -> Result<Checkpoint, AppError> {
    let content = fs::read_to_string(path)?;
    let checkpoint = serde_json::from_str(&content)?;
    Ok(checkpoint)
}
```

### 4.2. Контроль Clippy для сложности
В проекте активны жесткие проверки Clippy:
- `#![deny(clippy::cognitive_complexity)]` (порог: 15);
- `#![deny(clippy::too_many_lines)]` (порог: 60 строк);
- `#![deny(clippy::too_many_arguments)]` (порог: 5 аргументов).

---

## 5. Чеклист проверки Ревьюера (Complexity Review Checklist)

При аудите изменений субагент «Ревьюер» проверяет:
- [ ] Ни одна новая или измененная функция не превышает **50 строк кода**.
- [ ] Цикломатическая сложность каждой функции $CC \le 12$.
- [ ] Глубина вложенности блоков нигде не превышает **3 уровней**.
- [ ] Отсутствуют вложенные тернарные операторы `condition ? a ? b : c : d`.
- [ ] Функции с $>3$ аргументами оформлены через интерфейс настроек (`Options`).
- [ ] Тяжелая бизнес-логика отделена от рендера UI (вынесена в хуки / сторы / DAL).
- [ ] Отсутствуют методы-монолиты на сотни строк в командах Tauri IPC.
