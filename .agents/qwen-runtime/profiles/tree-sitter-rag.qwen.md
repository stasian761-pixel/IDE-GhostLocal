# SKILL: tree-sitter-rag
TRIGGER: >-

## INSTRUCTIONS
# Навык: Семантический AST-парсер & Векторная RAG-память (`tree-sitter-rag`)

> **Проект:** LocalGhost IDE — 100% Offline-First AI-IDE
> **Связанные регламенты:**
> - 🗄️ [03-database-transaction-rules.md](file:///k:/New%20project%20IDE/Rules/03-database-transaction-rules.md)
> - ⚡ [02-hardware-budget-sidecar-rules.md](file:///k:/New%20project%20IDE/Rules/02-hardware-budget-sidecar-rules.md)
> - ⚙️ [09-rust-core-systems-rules.md](file:///k:/New%20project%20IDE/Rules/09-rust-core-systems-rules.md)
> **Команды вызова:** `/tree-sitter`, `/rag-vector`
> **Целевое железо:** 10 ядер Intel Xeon E5-2630 v4 (AVX2, 0 МБ VRAM)

## 1. Назначение и контекст применения

Навык **`tree-sitter-rag`** отвечает за построение и опрос локального семантического индекса кодовой базы проекта:
1. Синтаксический разбор файлов без наивного разрезания по строкам: разрезание по границам AST-узлов (функции, методы, классы, структуры, интерфейсы).
2. Вычисление эмбеддингов через модель `nomic-embed-text-v1.5` строго на CPU процессора Xeon (0 МБ VRAM видеокарты).
3. Индексация и быстрый поиск ближайших соседей (KNN) через расширение `sqlite-vec` в файле `<project_root>\.localghost\project.db`.
4. Точный подсчет токенов словаря Qwen2.5 (152 064 токена) через крейт `tokenizers`.

## 2. Пошаговый протокол реализации

### Шаг 1. AST-чанкинг через Tree-sitter
Каждый файл разбирается парсером соответствующего языка (TypeScript, JavaScript, Rust, Python):

```rust
use tree_sitter::{Parser, Query, QueryCursor};

pub struct CodeChunk {
    pub file_path: String,
    pub chunk_type: &'static str, // "function" | "class" | "impl"
    pub identifier: String,
    pub start_line: usize,
    pub end_line: usize,
    pub content: String,
}

// Запрос для Rust: функции и блоки реализаций
const RUST_QUERY: &str = "
    (function_item name: (identifier) @fn_name) @function
    (impl_item type: (type_identifier) @impl_name) @impl
";
```

### Шаг 2. Векторизация на CPU (0 МБ VRAM)
Эмбеддинги считаются параллельно по пулу потоков `rayon` на 10 физических ядрах процессора Xeon E5-2630 v4:
- Размерность вектора `nomic-embed-text`: **768 измерений** (FP32).
- Нормализация вектора ($L_2$ norm) перед записью в SQLite для быстрого косинусного сходства.

### Шаг 3. Запись и поиск в sqlite-vec
Использование виртуальной таблицы `vec0`:

```sql
-- DDL таблицы векторного индекса в project.db
CREATE VIRTUAL TABLE IF NOT EXISTS chunk_embeddings USING vec0(
    chunk_id TEXT PRIMARY KEY,
    embedding float[768] distance_metric=cosine
);

-- Быстрый KNN-поиск топ-5 релевантных сниппетов
SELECT 
    chunk_id, 
    distance 
FROM chunk_embeddings 
WHERE embedding MATCH :query_vector 
ORDER BY distance 
LIMIT 5;
```

### Шаг 4. Бюджетирование контекста токенов (RAG Context Estimator)
Контекстное окно модели Qwen2.5-Coder составляет 16 384 токена.
Бюджет распределяется строго по квотам:

[TRUNCATED_FOR_QWEN_BUDGET: Read references/ on demand via read_file.]
