---
name: code-quality-localghost
description: >-
  Активирует Регламент-04: Стандарты кода TypeScript + Rust для LocalGhost IDE.
  Используй ВСЕГДА при написании нового кода, рефакторинге, code review, добавлении зависимостей,
  написании тестов (Vitest, cargo test, tauri-driver) и запуске линтеров (Biome, Clippy).
  Команда вызова: /quality или /lint-test.
---

# Навык: Стандарты кода TypeScript (Frontend) и Rust (Core Engine)

> **Правило-источник:** [04-code-quality-typescript-rust-rules.md](file:///k:/New%20project%20IDE/Rules/04-code-quality-typescript-rust-rules.md)  
> **Команда вызова:** `/quality`, `/lint-test`  
> **Проект:** LocalGhost IDE — React 19 + TypeScript 5.x + Tauri v2 + Rust

---

## Когда активировать

- Написание любого нового TypeScript или Rust кода
- Рефакторинг существующего кода
- Добавление новых npm или cargo зависимостей
- Code review задачи (роль Ревьюера)
- Написание тестов (Vitest, cargo test, tauri-driver)
- Запуск CI/CD пайплайна или pre-commit хуков
- Обнаружение типа `any` или `.unwrap()` вне тестов

---

## Пошаговый протокол для агента

### Шаг 1. Запуск QA-пайплайна

```bash
# 1. Frontend: форматирование и линтинг (запрет any!)
npx @biomejs/biome check --write ./src

# 2. Frontend: модульные тесты
npx vitest run

# 3. Frontend: проверка типов без компиляции
npx tsc --noEmit

# 4. Rust: статический анализ (ошибки = провал CI)
cargo clippy --all-targets -- -D warnings

# 5. Rust: единый формат
cargo fmt --all --check

# 6. Rust: тесты ядра
cargo test --all
```

### Шаг 2. TypeScript — проверка типизации

```typescript
// ЗАПРЕЩЕНО
function parseGgufMeta(data: any): GgufMetadata { ... }
const handler = (e: any) => { ... }

// ПРАВИЛЬНО
function parseGgufMeta(data: unknown): GgufMetadata {
    return ggufMetadataSchema.parse(data); // zod-валидация
}
const handler = (e: React.MouseEvent<HTMLButtonElement>) => { ... }
```

**Дискриминантные объединения:**
```typescript
// ЗАПРЕЩЕНО: булевы флаги
type ModelState = { isLoading: boolean; isError: boolean; isReady: boolean };

// ПРАВИЛЬНО: Discriminated Union
type ModelState =
  | { status: 'idle' }
  | { status: 'loading'; progress: number }
  | { status: 'ready'; modelName: string; tokensPerSec: number }
  | { status: 'error'; message: string; retryable: boolean };
```

**Явные типы возврата:**
```typescript
// ПРАВИЛЬНО
export async function createCheckpoint(projectId: string): Promise<Checkpoint> { ... }
export function formatTokensPerSec(tps: number): string { ... }
```

### Шаг 3. Rust — проверка обработки ошибок

```rust
// ЗАПРЕЩЕНО в рабочем коде
let config = serde_json::from_str(&json_str).unwrap();
let file = std::fs::read_to_string("config.json").expect("file must exist");

// ПРАВИЛЬНО
let config = serde_json::from_str::<AppConfig>(&json_str)
    .map_err(|e| AppError::ConfigParse(e.to_string()))?;
```

### Шаг 4. Написание тестов

**Vitest — структура:**
```typescript
import { describe, it, expect } from 'vitest';

describe('GgufParser', () => {
    it('парсит заголовок v3 и возвращает метаданные', () => {
        const result = parseGgufHeader(MOCK_HEADER_BYTES);
        expect(result.architecture).toBe('qwen2');
        expect(result.quantization).toBe('Q5_K_M');
    });

    it('выбрасывает ошибку при невалидном magic number', () => {
        expect(() => parseGgufHeader(INVALID_BYTES)).toThrow('Invalid GGUF magic');
    });
});
```

**Cargo test — изолированные файловые операции:**
```rust
#[cfg(test)]
mod tests {
    use tempfile::tempdir;

    #[tokio::test]
    async fn test_atomic_checkpoint_rollback() {
        let dir = tempdir().unwrap(); // .unwrap() OK только в тестах
        let test_file = dir.path().join("main.rs");
        std::fs::write(&test_file, "fn main() {}").unwrap();

        let snapshot = create_snapshot(&test_file).await.unwrap();
        std::fs::write(&test_file, "CORRUPTED").unwrap();
        restore_snapshot(&snapshot).await.unwrap();

        assert_eq!(
            std::fs::read_to_string(&test_file).unwrap(),
            "fn main() {}"
        );
    }
}
```

### Шаг 5. Checklist REVIEW PASSED

- [ ] `npx @biomejs/biome check ./src` — код **0** (нет ошибок, нет `any`)
- [ ] `npx vitest run` — все тесты **зеленые**
- [ ] `npx tsc --noEmit` — нет ошибок типов
- [ ] `cargo clippy -- -D warnings` — код **0**
- [ ] `cargo test --all` — все тесты **зеленые**
- [ ] Нет `.unwrap()` / `.expect()` вне `#[cfg(test)]`
- [ ] Нет `fetch()` / `XMLHttpRequest` к внешним URL
- [ ] Все UI-состояния — Discriminated Unions
- [ ] Все экспортируемые функции имеют явные типы возврата
