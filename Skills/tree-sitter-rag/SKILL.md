---
name: tree-sitter-rag
description: >-
  Семантический AST-разбор кода (tree-sitter), векторные эмбеддинги nomic-embed и RAG-поиск в sqlite-vec для LocalGhost IDE.
  Используй ВСЕГДА при индексации файлов проекта, чанкинге по границам функций и классов (TS, JS, Rust, Python),
  генерации векторных эмбеддингов на CPU Xeon E5-2630 v4 (AVX2), выполнении KNN-поиска в sqlite-vec,
  расчете расхода контекста токенов (FEAT-SCR06-012, FEAT-SCR06-013, TASK-021).
  Команды вызова: /tree-sitter, /rag-vector.
---

# Навык: Семантический AST-парсер & Векторная RAG-память (`tree-sitter-rag`)

> **Проект:** LocalGhost IDE — 100% Offline-First AI-IDE  
> **Связанные регламенты:**  
> - 🗄️ [03-database-transaction-rules.md](file:///k:/New%20project%20IDE/Rules/03-database-transaction-rules.md)  
> - ⚡ [02-hardware-budget-sidecar-rules.md](file:///k:/New%20project%20IDE/Rules/02-hardware-budget-sidecar-rules.md)  
> - ⚙️ [09-rust-core-systems-rules.md](file:///k:/New%20project%20IDE/Rules/09-rust-core-systems-rules.md)  
> **Команды вызова:** `/tree-sitter`, `/rag-vector`  
> **Целевое железо:** 10 ядер Intel Xeon E5-2630 v4 (AVX2, 0 МБ VRAM)

---

## 1. Назначение и контекст применения

Навык **`tree-sitter-rag`** отвечает за построение и опрос локального семантического индекса кодовой базы проекта:
1. Синтаксический разбор файлов без наивного разрезания по строкам: разрезание по границам AST-узлов (функции, методы, классы, структуры, интерфейсы).
2. Вычисление эмбеддингов через модель `nomic-embed-text-v1.5` строго на CPU процессора Xeon (0 МБ VRAM видеокарты).
3. Индексация и быстрый поиск ближайших соседей (KNN) через расширение `sqlite-vec` в файле `<project_root>\.localghost\project.db`.
4. Точный подсчет токенов словаря Qwen2.5 (152 064 токена) через крейт `tokenizers`.

---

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
- Системный промпт и правила проекта: **~1 500 токенов**;
- История сообщений диалога: **~3 000 токенов**;
- RAG-контекст извлеченного кода: **до 4 000 токенов**;
- Текущий открытый файл в Monaco: **до 4 000 токенов**;
- Резерв генерации ответа модели: **~3 800 токенов**.

---

## 3. Чеклист проверки перед закрытием задачи

- [ ] Файлы нарезаются по AST-границам функций и классов, а не по фиксированному количеству строк.
- [ ] Инференс эмбеддингов задействует только CPU (VRAM RX 580 не расходуется).
- [ ] База `project.db` сохраняет векторы с размерностью 768 float.
- [ ] Суммарный объем подмешиваемого RAG-контекста не превышает 4 000 токенов.
- [ ] Отработано удаление векторов из `chunk_embeddings` при удалении или изменении файла.
