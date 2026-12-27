use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};

use crate::commands::subagents::ChatHistoryMessage;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum EngineeringWorkflowMode {
    SimpleTask,          // Code -> Test -> Docs
    ComplexTask,         // Plan -> Parallel Plan Audit -> Loop [Code -> Test -> Review] -> Docs
    Refactoring,         // Analyze -> Refactor -> Verify -> Test -> Docs
    EngineeringAdvisory, // First Principles critique / creative optimizations / trade-offs
    ResearchAndWeb,      // Query -> Verify/Fill Gaps -> Structure -> Remember
    Casual,              // Direct engineering banter
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillGapProposal {
    pub domain: String,
    pub suggested_skill_name: String,
    pub reason: String,
    pub suggested_tools: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompetenceAudit {
    pub matched_skills: Vec<String>,
    pub missing_skills: Vec<SkillGapProposal>,
}

struct IdeDomainRule {
    keywords: &'static [&'static str],
    skills: &'static [&'static str],
}

struct SpecializedGapRule {
    domain: &'static str,
    keywords: &'static [&'static str],
    suggested_skill_name: &'static str,
    reason: &'static str,
    suggested_tools: &'static [&'static str],
}

const IDE_DOMAIN_RULES: &[IdeDomainRule] = &[
    IdeDomainRule {
        keywords: &["rust", "tauri", "cargo", "clippy", "tokio", "ipc", "serde"],
        skills: &["coder", "tauri-audit", "code-quality"],
    },
    IdeDomainRule {
        keywords: &["typescript", "javascript", "рефактор", "refactor"],
        skills: &["coder", "code-quality"],
    },
    IdeDomainRule {
        keywords: &[
            "sqlite",
            "rusqlite",
            "sqlite-vec",
            "pragma",
            "wal",
            "sql",
            "бд",
            "база данных",
            "базы данных",
        ],
        skills: &["database-transaction"],
    },
    IdeDomainRule {
        keywords: &[
            "react",
            "ui",
            "интерфейс",
            "компонент",
            "tailwind",
            "oklch",
            "monaco",
            "xterm",
            "вёрстк",
            "верстк",
            "дизайн",
        ],
        skills: &["design-system", "monaco-xterm-expert"],
    },
    IdeDomainRule {
        keywords: &[
            "git",
            "libgit2",
            "git2",
            "коммит",
            "commit",
            "merge",
            "слияни",
            "hunk",
            "revwalk",
        ],
        skills: &["git2-engine"],
    },
    IdeDomainRule {
        keywords: &[
            "dap",
            "отладк",
            "отладчик",
            "debugger",
            "breakpoint",
            "брейкпоинт",
            "gdb",
            "lldb",
        ],
        skills: &["dap-debugger"],
    },
    IdeDomainRule {
        keywords: &[
            "rag",
            "tree-sitter",
            "ast",
            "эмбеддинг",
            "embedding",
            "nomic-embed",
            "векторн",
            "чанкинг",
        ],
        skills: &["tree-sitter-rag"],
    },
    IdeDomainRule {
        keywords: &[
            "perf",
            "профилир",
            "производительн",
            "latency",
            "латентн",
            "60 fps",
            "fps",
            "бенчмарк",
            "benchmark",
        ],
        skills: &["perf-profiler"],
    },
    IdeDomainRule {
        keywords: &[
            "тест",
            "test",
            "vitest",
            "мутац",
            "mutation",
            "покрыти",
            "coverage",
            "tdd",
        ],
        skills: &["test-writer", "mutation-testing"],
    },
    IdeDomainRule {
        keywords: &[
            "nsis",
            "инсталлятор",
            "installer",
            "упаковк",
            "бандлинг",
            "релизн",
        ],
        skills: &["tauri-packager"],
    },
    IdeDomainRule {
        keywords: &[
            "sidecar",
            "сайдкар",
            "llama-server",
            "jobobject",
            "win32",
            "vram",
            "rx 580",
            "vulkan",
            "avx2",
            "gguf",
        ],
        skills: &["win32-sidecar-supervisor", "hardware-budget-sidecar"],
    },
    IdeDomainRule {
        keywords: &[
            "air-gap",
            "offline",
            "офлайн",
            "телеметри",
            "127.0.0.1",
            "shield",
            "vsix",
            "mcp",
        ],
        skills: &["air-gapped-shield"],
    },
    IdeDomainRule {
        keywords: &[
            "vpn",
            "cloudflare",
            "happ",
            "wintun",
            "xray",
            "warp",
            "wireguard",
            "vps",
        ],
        skills: &["vpn-cf-audit"],
    },
    IdeDomainRule {
        keywords: &[
            "devtools",
            "скриншот",
            "screenshot",
            "стек-трейс",
            "stack trace",
            "qa",
        ],
        skills: &["qa-devtools-screenshot"],
    },
];

const SPECIALIZED_GAP_RULES: &[SpecializedGapRule] = &[
    SpecializedGapRule {
        domain: "Kubernetes / Helm / K8s",
        keywords: &["k8s", "kubernetes", "helm", "autoscaler", "hpa"],
        suggested_skill_name: "kubernetes-ops",
        reason: "В базовом наборе нет профильного скилла по манифестам Kubernetes/Helm, HPA и отказоустойчивости кластера.",
        suggested_tools: &["kubectl CLI", "helm CLI", "kubernetes-mcp-server"],
    },
    SpecializedGapRule {
        domain: "WebRTC / SFU / Media Streaming",
        keywords: &["webrtc", "sfu", "turn", "stun", "sdp", "ice"],
        suggested_skill_name: "webrtc-streaming-architect",
        reason: "В базовом наборе нет скилла для WebRTC/SFU-топологий, NAT traversal (TURN/STUN/ICE) и медиапотоков.",
        suggested_tools: &[
            "coturn diagnostics",
            "WebRTC stats inspector",
            "mediasoup/livekit CLI",
        ],
    },
    SpecializedGapRule {
        domain: "eBPF / Linux Kernel Tracing",
        keywords: &["ebpf", "xdp", "bpftrace", "libbpf"],
        suggested_skill_name: "ebpf-kernel-telemetry",
        reason: "Отсутствует скилл для программ eBPF/XDP, ограничений верификатора ядра Linux и безопасного трейсинга.",
        suggested_tools: &["bpftool", "bpftrace", "clang/llvm-bpf"],
    },
    SpecializedGapRule {
        domain: "Docker / Containers",
        keywords: &["dockerfile", "docker-compose", "containerd", "docker"],
        suggested_skill_name: "docker-compose-ops",
        reason: "Нет выделенного скилла для multi-stage Docker-сборок, безопасности контейнеров и оркестрации compose.",
        suggested_tools: &["docker CLI", "hadolint", "trivy scanner"],
    },
    SpecializedGapRule {
        domain: "Terraform / IaC",
        keywords: &["terraform", "ansible", "pulumi"],
        suggested_skill_name: "iac-terraform-ops",
        reason: "Нет скилла по Infrastructure-as-Code, управлению state и статической проверке облачных политик.",
        suggested_tools: &["terraform CLI", "tflint", "checkov"],
    },
    SpecializedGapRule {
        domain: "GraphQL / gRPC",
        keywords: &["graphql", "grpc", "protobuf", ".proto"],
        suggested_skill_name: "api-schema-grpc-graphql",
        reason: "Нет профильного скилла для контрактов gRPC/Protobuf и GraphQL, эволюции схем и совместимости API.",
        suggested_tools: &["buf CLI", "protoc", "grpcurl"],
    },
    SpecializedGapRule {
        domain: "Embedded / Firmware",
        keywords: &["stm32", "esp32", "freertos", "прошивк", "микроконтроллер"],
        suggested_skill_name: "embedded-firmware-engineer",
        reason: "Отсутствует скилл для embedded-разработки, ограничений RAM/Flash, периферии МК и задач RTOS.",
        suggested_tools: &["probe-rs", "openocd", "esptool"],
    },
    SpecializedGapRule {
        domain: "Load Testing / Chaos",
        keywords: &["k6", "jmeter", "нагрузочн", "chaos"],
        suggested_skill_name: "load-chaos-testing",
        reason: "Нет профильного скилла для нагрузочных сценариев, SLA-порогов и chaos-инженерии.",
        suggested_tools: &["k6 CLI", "wrk/oha", "flamegraph"],
    },
    SpecializedGapRule {
        domain: "ML / PyTorch / Fine-Tuning",
        keywords: &["pytorch", "transformers", "vllm", "onnx", "обучение модели"],
        suggested_skill_name: "ml-training-ops",
        reason: "Нет скилла по обучению/дообучению моделей (PyTorch/ONNX/vLLM), квантованию и профилированию GPU.",
        suggested_tools: &["python/torch profiler", "nvidia-smi/rocm-smi", "gguf-converter"],
    },
    SpecializedGapRule {
        domain: "Blockchain / Smart Contracts",
        keywords: &["solidity", "foundry", "smart contract", "смарт-контракт"],
        suggested_skill_name: "smart-contract-auditor",
        reason: "Отсутствует скилл аудита смарт-контрактов, защиты от уязвимостей и инвариантного фаззинга.",
        suggested_tools: &["forge/foundry", "slither", "anvil"],
    },
    SpecializedGapRule {
        domain: "PostgreSQL / Redis / Kafka",
        keywords: &["postgres", "redis", "kafka", "clickhouse", "rabbitmq"],
        suggested_skill_name: "distributed-data-infra",
        reason: "Базовый скилл БД покрывает SQLite, но нет скилла для кластерных СУБД, кэшей и брокеров сообщений.",
        suggested_tools: &["psql/EXPLAIN ANALYZE", "redis-cli", "kcat"],
    },
];

/// Matches short ASCII tokens (`<= 4` chars) on word boundaries to prevent false positives
/// (e.g. `"ice"` in `"service"`, `"turn"` in `"return"`, `"wal"` in `"walk"`).
fn contains_keyword(lower: &str, keyword: &str) -> bool {
    let needs_word_boundary = keyword.len() <= 4
        && keyword
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_');
    if !needs_word_boundary {
        return lower.contains(keyword);
    }

    for (idx, _) in lower.match_indices(keyword) {
        let before_ok = lower[..idx]
            .chars()
            .next_back()
            .is_none_or(|c| !c.is_alphanumeric() && c != '_');
        let after_ok = lower[idx + keyword.len()..]
            .chars()
            .next()
            .is_none_or(|c| !c.is_alphanumeric() && c != '_');
        if before_ok && after_ok {
            return true;
        }
    }
    false
}

fn has_code_or_problem_context(prompt: &str, lower: &str) -> bool {
    const CONTEXT_MARKERS: &[&str] = &[
        "```",
        "fn ",
        "function ",
        "class ",
        "async ",
        "фрагмент",
        "функц",
        "метод",
        "модул",
        "запрос",
        "проблем",
        "ошибк",
        "баг",
        "уязвим",
    ];
    prompt.contains("```") || CONTEXT_MARKERS.iter().any(|m| lower.contains(m))
}

fn is_refactoring_prompt(prompt: &str, lower: &str) -> bool {
    const EXPLICIT_REFACTOR_MARKERS: &[&str] = &[
        "рефактор",
        "отрефактор",
        "analyze -> refactor",
        "перепиши чище",
        "упрости код",
        "разбей функцию",
        "устрани дублирование",
        "почисти код",
        "убери запахи",
        "refactor",
        "clean up",
        "tech debt",
    ];
    if EXPLICIT_REFACTOR_MARKERS.iter().any(|m| lower.contains(m)) {
        return true;
    }

    const DEFECT_REFACTOR_MARKERS: &[&str] = &["race condition", "утечк", "n+1", "цикломатическ"];
    let is_greenfield_arch =
        (lower.contains("спроектир") || lower.contains("с нуля")) && !prompt.contains("```");
    if !is_greenfield_arch && DEFECT_REFACTOR_MARKERS.iter().any(|m| lower.contains(m)) {
        return true;
    }

    if lower.contains("оптимизируй код") && has_code_or_problem_context(prompt, lower)
    {
        return true;
    }

    const CODE_BLOCK_DEFECT_MARKERS: &[&str] =
        &["баг", "ошибк", "уязвим", "проблем", "паник", "завис"];
    prompt.contains("```") && CODE_BLOCK_DEFECT_MARKERS.iter().any(|m| lower.contains(m))
}

const TECH_REQUIREMENT_SIGNALS: &[&str] = &[
    "api",
    "бд",
    "sql",
    "sqlite",
    "postgres",
    "redis",
    "kafka",
    "кэш",
    "кеш",
    "авториз",
    "аутентиф",
    "токен",
    "jwt",
    "шифров",
    "безопасн",
    "очеред",
    "асинхрон",
    "async",
    "tokio",
    "grpc",
    "graphql",
    "rest",
    "websocket",
    "тест",
    "метрик",
    "мониторинг",
    "логир",
    "отказ",
    "retry",
    "rate limit",
    "балансир",
    "шардир",
    "репликац",
    "воркер",
    "docker",
    "terraform",
    "rust",
    "typescript",
    "react",
    "tauri",
    "протокол",
    "валидац",
    "транзакц",
];

const SIMPLE_TASK_MARKERS: &[&str] = &[
    "напиши на typescript",
    "напиши на rust",
    "чистую функци",
    "напиши функци",
    "реализуй",
    "создай утилиту",
    "добавь валидац",
    "парсер",
    "rate limiter",
    "token bucket",
    "напиши класс",
    "сделай компонент",
    "напиши тест",
    "напиши скрипт",
    "код на rust",
    "код на typescript",
    "напиши код",
    "создай компонент",
    "создай функци",
    "создай класс",
    "добавь тест",
    "implement",
    "write a function",
    "write a class",
];

const SIMPLE_ACTION_VERBS: &[&str] = &[
    "напиши",
    "создай",
    "сделай",
    "добавь",
    "исправь",
    "почини",
    "сгенерируй",
];

const SIMPLE_TECH_TARGETS: &[&str] = &[
    "функц",
    "класс",
    "метод",
    "скрипт",
    "модул",
    "компонент",
    "валидатор",
    "алгоритм",
    "эндпоинт",
    "endpoint",
    "regex",
    "регулярк",
    "rust",
    "typescript",
    "python",
    "react",
    "tauri",
    "sqlite",
    "sql",
];

fn is_long_multi_requirement_tech_prompt(prompt: &str, lower: &str) -> bool {
    if prompt.chars().count() < 160 {
        return false;
    }
    let matches = TECH_REQUIREMENT_SIGNALS
        .iter()
        .filter(|kw| contains_keyword(lower, kw))
        .count();
    matches >= 2
}

fn is_complex_plan_continuation(lower: &str, history: &[ChatHistoryMessage]) -> bool {
    const CONTINUATION_MARKERS: &[&str] = &[
        "следующий этап",
        "продолжи план",
        "по этому плану",
        "к следующему этапу",
        "переходи к шагу",
    ];
    if !CONTINUATION_MARKERS.iter().any(|m| lower.contains(m)) {
        return false;
    }
    history.iter().rev().take(6).any(|msg| {
        let h = msg.content.to_lowercase();
        h.contains("план") || h.contains("архитектур") || h.contains("подзадач")
    })
}

const MULTI_MODULE_ARCH_MARKERS: &[&str] = &[
    "подсистем",
    "спроектир",
    "декомпозир",
    "распределенн",
    "распределённ",
    "kubernetes",
    "k8s",
    "webrtc",
    "ebpf",
    "микросервис",
    "с нуля",
    "несколько модул",
    "план реализации",
    "составь план",
    "loop [code -> test -> review]",
];

fn has_multi_module_arch_marker(lower: &str) -> bool {
    MULTI_MODULE_ARCH_MARKERS
        .iter()
        .any(|m| contains_keyword(lower, m))
}

fn is_engineering_advisory_prompt(lower: &str) -> bool {
    const COMPLEX_OVERRIDE_MARKERS: &[&str] = &[
        "составь план реализации",
        "декомпозир",
        "loop [code -> test -> review]",
    ];
    if COMPLEX_OVERRIDE_MARKERS.iter().any(|m| lower.contains(m)) {
        return false;
    }

    const DIRECT_ADVISORY_MARKERS: &[&str] = &[
        "зацени архитектуру",
        "скажи честно, что думаешь",
        "что думаешь",
        "предложи 3",
        "нестандартные",
        "креативные",
        "разбери корневые причины",
        "предложи изящный инженерный паттерн",
        "как бы ты спроектировал пайплайн",
        "опираясь на наши удачные",
    ];
    if DIRECT_ADVISORY_MARKERS.iter().any(|m| lower.contains(m)) {
        return true;
    }

    const OPTIMIZATION_DEPTH_MARKERS: &[&str] =
        &["компромисс", "first principles", "фриз", "hdd", "vram"];
    lower.contains("оптимизац")
        && OPTIMIZATION_DEPTH_MARKERS
            .iter()
            .any(|m| contains_keyword(lower, m))
}

fn is_complex_task_prompt(prompt: &str, lower: &str, history: &[ChatHistoryMessage]) -> bool {
    const COMPLEX_MARKERS: &[&str] = &[
        "спроектир",
        "архитектур",
        "декомпозир",
        "подсистем",
        "распределенн",
        "распределённ",
        "микросервис",
        "autoscal",
        "webrtc",
        "kubernetes",
        "k8s",
        "ebpf",
        "конвейер",
        "pipeline",
        "интеграц",
        "миграци",
        "с нуля",
        "полноценн",
        "несколько модул",
        "этап",
        "план реализации",
        "составь план",
        "пошаговый план",
        "loop [code -> test -> review]",
    ];
    COMPLEX_MARKERS.iter().any(|m| contains_keyword(lower, m))
        || is_long_multi_requirement_tech_prompt(prompt, lower)
        || is_complex_plan_continuation(lower, history)
}

fn is_simple_task_prompt(prompt: &str, lower: &str) -> bool {
    if has_multi_module_arch_marker(lower) {
        return false;
    }
    if lower.contains("простой задачи") || lower.contains("code -> test -> docs") {
        return true;
    }
    if lower.contains("архитектур") {
        return false;
    }
    if SIMPLE_TASK_MARKERS.iter().any(|m| lower.contains(m)) {
        return true;
    }
    let has_verb = SIMPLE_ACTION_VERBS.iter().any(|v| lower.contains(v));
    let has_target = prompt.contains("```")
        || SIMPLE_TECH_TARGETS
            .iter()
            .any(|t| contains_keyword(lower, t));
    has_verb && has_target
}

fn is_research_prompt(prompt: &str, lower: &str) -> bool {
    const RESEARCH_MARKERS: &[&str] = &[
        "погугли",
        "сравни актуальные",
        "погод",
        "новости",
        "новост",
        "курс",
    ];
    if RESEARCH_MARKERS.iter().any(|m| lower.contains(m)) {
        return true;
    }
    !prompt.contains("```") && lower.contains("найди")
}

/// Deterministically classifies an engineering user prompt into an adaptive workflow mode.
pub fn classify_engineering_workflow(
    prompt: &str,
    history: &[ChatHistoryMessage],
    has_web_context: bool,
) -> EngineeringWorkflowMode {
    if has_web_context {
        return EngineeringWorkflowMode::ResearchAndWeb;
    }
    let trimmed = prompt.trim();
    if trimmed.is_empty() {
        return EngineeringWorkflowMode::Casual;
    }
    let lower = trimmed.to_lowercase();

    if is_refactoring_prompt(trimmed, &lower) {
        return EngineeringWorkflowMode::Refactoring;
    }
    if is_simple_task_prompt(trimmed, &lower) {
        return EngineeringWorkflowMode::SimpleTask;
    }
    if is_engineering_advisory_prompt(&lower) {
        return EngineeringWorkflowMode::EngineeringAdvisory;
    }
    if is_complex_task_prompt(trimmed, &lower, history) {
        return EngineeringWorkflowMode::ComplexTask;
    }
    if is_research_prompt(trimmed, &lower) {
        return EngineeringWorkflowMode::ResearchAndWeb;
    }
    EngineeringWorkflowMode::Casual
}

/// Audits matched installed IDE skills and detects missing specialized domain skills/tools.
pub fn analyze_competence_and_skill_gaps(
    prompt: &str,
    installed_skills: &[String],
) -> CompetenceAudit {
    let lower = prompt.to_lowercase();
    let installed_lookup: BTreeSet<String> = installed_skills
        .iter()
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty())
        .collect();

    let mut matched = BTreeSet::new();
    for rule in IDE_DOMAIN_RULES {
        if !rule.keywords.iter().any(|kw| contains_keyword(&lower, kw)) {
            continue;
        }
        for &skill in rule.skills {
            if installed_lookup.contains(&skill.to_ascii_lowercase()) {
                matched.insert(skill.to_string());
            }
        }
    }

    let mut missing = Vec::new();
    for rule in SPECIALIZED_GAP_RULES {
        if !rule.keywords.iter().any(|kw| contains_keyword(&lower, kw)) {
            continue;
        }
        let skill_key = rule.suggested_skill_name.to_ascii_lowercase();
        if installed_lookup.contains(&skill_key) {
            matched.insert(rule.suggested_skill_name.to_string());
        } else {
            missing.push(SkillGapProposal {
                domain: rule.domain.to_string(),
                suggested_skill_name: rule.suggested_skill_name.to_string(),
                reason: rule.reason.to_string(),
                suggested_tools: rule
                    .suggested_tools
                    .iter()
                    .map(|t| (*t).to_string())
                    .collect(),
            });
        }
    }

    CompetenceAudit {
        matched_skills: matched.into_iter().collect(),
        missing_skills: missing,
    }
}

fn format_competence_audit_block(audit: &CompetenceAudit) -> Option<String> {
    if audit.matched_skills.is_empty() && audit.missing_skills.is_empty() {
        return None;
    }

    let mut lines = Vec::new();
    if !audit.matched_skills.is_empty() {
        lines.push(format!(
            "- Совпавшие установленные скиллы IDE: {}",
            audit.matched_skills.join(", ")
        ));
    }

    if !audit.missing_skills.is_empty() {
        lines.push(
            "- ОБЯЗАТЕЛЬНО добавь в конце ответа раздел «Аудит компетенций и предложение скиллов/инструментов»: \
             честно укажи, каких профильных скиллов не хватает для идеального исполнения, предложи создать их \
             (укажи имя скилла, что включить в `SKILL.md`, и при согласии предложи создать через `<create_skill>`) \
             и перечисли рекомендуемые CLI/MCP-инструменты:"
                .to_string(),
        );
        for gap in &audit.missing_skills {
            lines.push(format!(
                "  * Домен «{}»: предложить скилл `{}` — {} Инструменты: {}.",
                gap.domain,
                gap.suggested_skill_name,
                gap.reason,
                gap.suggested_tools.join(", ")
            ));
        }
    }

    Some(format!(
        "[САМОАНАЛИЗ КОМПЕТЕНЦИЙ И СКИЛЛОВ]\n{}",
        lines.join("\n")
    ))
}

const SKILLS_NO_EXEC_GUARD: &str =
    "ВАЖНО: скиллы из .agents/skills/ — это текстовые методички, НЕ исполняемый JS/Node-код! \
     КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО вызывать <run_command> с require('./skills/...') или node -e — \
     пиши весь код, тесты и анализ напрямую в ответе!";

const SIMPLE_TASK_DIRECTIVE: &str = "\
[ИНЖЕНЕРНЫЙ ЦИКЛ: SimpleTask — Code -> Test -> Docs]
Выполни задачу строго по обязательным Markdown-разделам (закрой КАЖДЫЙ целиком):
### 1. Code
Чистый строго типизированный код без `any`/`.unwrap()` и заглушек, с защитой от NaN, отрицательных и невалидных входов.
### 2. Test
Реальные рабочие unit-тесты (happy path + edge cases + ошибки). В TypeScript-тестах КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО `as any` / `: any` (`Number.NaN` уже имеет тип `number`).
### 3. Docs
Контракт, алгоритмическая сложность O(...), пример использования.
В конце задай 1 короткий живой вопрос обратной связи.";

const COMPLEX_TASK_DIRECTIVE: &str = "\
[ИНЖЕНЕРНЫЙ ЦИКЛ: ComplexTask — Plan -> Parallel Plan Audit -> Loop [Code -> Test -> Review] -> Docs]
Компактно распредели объём, чтобы ВСЕ 5 обязательных Markdown-разделов завершились полностью без обрыва:
### 1. Plan
Декомпозиция на атомарные подзадачи, зависимости, интерфейсы и контракты.
### 2. Parallel Plan Audit
ОБЯЗАТЕЛЬНЫЙ критический аудит собственного плана: найди минимум 3 риска/слабых места (race conditions, SPOF, безопасность, лимиты памяти/латентности) и явно скорректируй план ДО реализации.
### 3. Loop [Code -> Test -> Review]
Обязательно приведи ключевой код/контракт, конкретный unit/integration тест и краткое саморевью закрытия найденных рисков.
### 4. Docs
Компактная ASCII-схема архитектуры, контракты и операционный чеклист.
### 5. Аудит компетенций
Совпавшие установленные скиллы + недостающие профильные скиллы (с предложением `<create_skill>`) и конкретные CLI/MCP-инструменты.
В конце задай 1 короткий живой вопрос обратной связи.";

const REFACTORING_DIRECTIVE: &str = "\
[ИНЖЕНЕРНЫЙ ЦИКЛ: Refactoring — Analyze -> Refactor -> Verify -> Test -> Docs]
Выполни рефакторинг строго по обязательным Markdown-разделам (закрой КАЖДЫЙ целиком):
### 1. Analyze
Перечисли ВСЕ баги и запахи кода: SQL-инъекция (`format!`), `.unwrap()`/паники, `MutexGuard` через `.await`/deadlock, невалидный `SELECT ... FOR UPDATE` в SQLite (нужен `BEGIN IMMEDIATE`), неверный знак/бизнес-логика (например `balance + amount` вместо списания и проверки недостатка средств), утечки и гонки.
### 2. Refactor
ПОЛНЫЙ рабочий безопасный код с `Result`, параметризованными запросами (`?1`/`params![]`), `BEGIN IMMEDIATE`, без `.await` под мьютексом и с проверкой инвариантов.
### 3. Verify
Пошаговая проверка каждого найденного в Analyze бага — подтверди, как именно он закрыт.
### 4. Test
Конкретные регрессионные unit-тесты, ловящие исходные баги.
### 5. Docs
Итог изменений и архитектурный смысл новой реализации.
В конце задай 1 короткий живой вопрос обратной связи.";

const ADVISORY_DIRECTIVE: &str = "\
[ИНЖЕНЕРНЫЙ РЕЖИМ: EngineeringAdvisory — First Principles & Инженерная Критика]
Отвечай в стиле дерзкого остроумного Senior-технаря с тонким инженерным сарказмом (без хамства и робо-отписок!), БЕЗ тяжёлой бюрократии `Plan -> Parallel Plan Audit -> Loop`.
Разбери суть от First Principles (латентность, IOPS/VRAM/RAM, KISS, стоимость владения и поддержки).
Если просят альтернативы или оптимизации — выдай минимум 3 чётко пронумерованных (`1.`, `2.`, `3.`) нестандартных оптимизации с честным разбором компромиссов, явно выбери **Лучший вариант** и заверши 1 коротким живым вопросом обратной связи (что именно зашло, чтобы закрепить паттерн)!";

const RESEARCH_DIRECTIVE: &str = "\
[ИНЖЕНЕРНЫЙ ЦИКЛ: ResearchAndWeb — Query -> Verify & Fill Gaps -> Structure -> Remember]
Выполни исследование строго по этапам:
1. Query & Verify — проверь полноту и свежесть данных; при пробелах самостоятельно доищи факты через `<web_search>`/`<web_fetch>`;
2. Structure — чётко структурируй ответ под запрос (суть -> таблица/пункты -> факты vs гипотезы);
3. Remember — если выведен важный устойчивый факт или вывод на будущее, сохрани его через `<remember trigger=\"...\" rule=\"...\" kind=\"learned_fact\" />`.";

fn workflow_stage_instructions(mode: EngineeringWorkflowMode) -> Option<&'static str> {
    match mode {
        EngineeringWorkflowMode::Casual => None,
        EngineeringWorkflowMode::SimpleTask => Some(SIMPLE_TASK_DIRECTIVE),
        EngineeringWorkflowMode::ComplexTask => Some(COMPLEX_TASK_DIRECTIVE),
        EngineeringWorkflowMode::Refactoring => Some(REFACTORING_DIRECTIVE),
        EngineeringWorkflowMode::EngineeringAdvisory => Some(ADVISORY_DIRECTIVE),
        EngineeringWorkflowMode::ResearchAndWeb => Some(RESEARCH_DIRECTIVE),
    }
}

/// Builds a compact adaptive workflow directive block injected into chat context.
/// Returns `None` for `Casual` mode to keep live conversational dialogue free of noise.
pub fn build_workflow_directive_block(
    mode: EngineeringWorkflowMode,
    audit: &CompetenceAudit,
) -> Option<String> {
    let base = workflow_stage_instructions(mode)?;
    let is_code_workflow = matches!(
        mode,
        EngineeringWorkflowMode::SimpleTask
            | EngineeringWorkflowMode::ComplexTask
            | EngineeringWorkflowMode::Refactoring
    );
    if !is_code_workflow {
        return Some(base.to_string());
    }

    let guarded = format!("{SKILLS_NO_EXEC_GUARD}\n\n{base}");
    match format_competence_audit_block(audit) {
        Some(audit_block) => Some(format!("{guarded}\n\n{audit_block}")),
        None => Some(guarded),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum CodeBlockLang {
    TypeScript,
    Rust,
}

struct FencedCodeBlock {
    lang: CodeBlockLang,
    body: String,
}

const TS_ANY_AUDIT_ISSUE: &str =
    "В TypeScript-коде/тестах найден запрещённый тип any (as any / : any). Убери все вхождения any — Number.NaN уже имеет тип number, для негативных тестов используй Number.NaN или unknown.";

const SQLITE_FOR_UPDATE_ISSUE: &str =
    "В Rust/SQLite-коде найден невалидный SELECT ... FOR UPDATE — SQLite не поддерживает FOR UPDATE! Замени на rusqlite транзакцию BEGIN IMMEDIATE с параметризацией ?1 / params![] (без sqlx FOR UPDATE).";

const RUST_SQL_INJECTION_ISSUE: &str =
    "В Rust-коде осталась SQL-инъекция через format! — замени на параметризованные запросы ?1 / params![].";

const RUST_PROD_UNWRAP_ISSUE: &str =
    "В production Rust-коде найден .unwrap() — замени на ? и возврат Result<T, E>.";

const RUST_SIGN_BUG_ISSUE: &str =
    "В рефакторинге списания баланса осталась ошибка знака (+ amount вместо вычитания - amount / checked_sub) и проверки недостатка средств.";

fn slice_refactoring_target(reply: &str, mode: EngineeringWorkflowMode) -> &str {
    if mode != EngineeringWorkflowMode::Refactoring {
        return reply;
    }
    let mut offset = 0usize;
    for line in reply.split_inclusive('\n') {
        let trimmed = line.trim_start();
        let lower = trimmed.to_lowercase();
        let is_refactor_heading = trimmed.starts_with('#')
            && (lower.contains("refactor") || lower.contains("рефакторинг"));
        if is_refactor_heading && reply[offset..].contains("```") {
            return &reply[offset..];
        }
        offset += line.len();
    }
    reply
}

fn parse_fence_lang(fence_rest: &str) -> Option<CodeBlockLang> {
    let tag = fence_rest
        .split_whitespace()
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();
    match tag.as_str() {
        "ts" | "typescript" | "tsx" => Some(CodeBlockLang::TypeScript),
        "rust" | "rs" => Some(CodeBlockLang::Rust),
        _ => None,
    }
}

fn extract_fenced_code_blocks(text: &str) -> Vec<FencedCodeBlock> {
    let mut blocks = Vec::new();
    let mut in_fence = false;
    let mut current_lang: Option<CodeBlockLang> = None;
    let mut buf: Vec<&str> = Vec::new();

    for line in text.lines() {
        let trimmed = line.trim_start();
        if !in_fence {
            if let Some(rest) = trimmed.strip_prefix("```") {
                current_lang = parse_fence_lang(rest);
                in_fence = true;
                buf.clear();
            }
            continue;
        }
        if trimmed.starts_with("```") {
            if let Some(lang) = current_lang.take() {
                blocks.push(FencedCodeBlock {
                    lang,
                    body: buf.join("\n"),
                });
            }
            in_fence = false;
            buf.clear();
        } else if current_lang.is_some() {
            buf.push(line);
        }
    }

    if in_fence && !buf.is_empty() {
        if let Some(lang) = current_lang {
            blocks.push(FencedCodeBlock {
                lang,
                body: buf.join("\n"),
            });
        }
    }
    blocks
}

fn strip_line_comment(line: &str) -> &str {
    let mut in_double = false;
    let mut escaped = false;
    let bytes = line.as_bytes();
    let mut i = 0usize;

    while i < bytes.len() {
        let b = bytes[i];
        if escaped {
            escaped = false;
            i += 1;
            continue;
        }
        if in_double && b == b'\\' {
            escaped = true;
        } else if b == b'"' {
            in_double = !in_double;
        } else if !in_double && b == b'/' && bytes.get(i + 1) == Some(&b'/') {
            return &line[..i];
        }
        i += 1;
    }
    line
}

fn strip_all_line_comments(code: &str) -> String {
    code.lines()
        .map(strip_line_comment)
        .collect::<Vec<_>>()
        .join("\n")
}

fn rust_production_part(code: &str) -> String {
    let mut prod_lines = Vec::new();
    for line in code.lines() {
        let trimmed = line.trim_start();
        if trimmed.starts_with("#[cfg(test)]")
            || trimmed.starts_with("#[test]")
            || trimmed.starts_with("#[tokio::test]")
            || trimmed.starts_with("#[sqlx::test]")
        {
            break;
        }
        prod_lines.push(strip_line_comment(line));
    }
    prod_lines.join("\n")
}

fn has_bounded_pattern(text: &str, needle: &str) -> bool {
    for (idx, _) in text.match_indices(needle) {
        let after = &text[idx + needle.len()..];
        let after_ok = after
            .chars()
            .next()
            .is_none_or(|c| !c.is_alphanumeric() && c != '_');
        if after_ok {
            return true;
        }
    }
    false
}

fn has_forbidden_ts_any(code: &str) -> bool {
    let stripped = strip_all_line_comments(code);
    stripped.contains("<any>")
        || has_bounded_pattern(&stripped, "as any")
        || has_bounded_pattern(&stripped, ": any")
        || has_bounded_pattern(&stripped, ":any")
}

fn has_rust_sql_format_injection(prod_code: &str) -> bool {
    const SQL_VERBS: &[&str] = &["select", "update", "insert", "delete"];
    let lower = prod_code.to_ascii_lowercase();

    for (idx, _) in lower.match_indices("format!") {
        let after = lower[idx + "format!".len()..].trim_start();
        let Some(after_paren) = after.strip_prefix('(') else {
            continue;
        };
        let trimmed = after_paren.trim_start();
        let without_raw = trimmed
            .strip_prefix('r')
            .map(|rest| rest.trim_start_matches('#'))
            .unwrap_or(trimmed);
        let Some(inside_quote) = without_raw.strip_prefix('"') else {
            continue;
        };
        let sql_head = inside_quote.trim_start();
        if SQL_VERBS.iter().any(|verb| sql_head.starts_with(verb)) {
            return true;
        }
    }
    false
}

fn is_balance_charge_refactor_prompt(prompt: &str, mode: EngineeringWorkflowMode) -> bool {
    if mode != EngineeringWorkflowMode::Refactoring {
        return false;
    }
    let lower = prompt.to_lowercase();
    (lower.contains("списан") || lower.contains("charge")) && lower.contains("balance + amount")
}

fn has_balance_sign_bug(rust_prod_blocks: &[String]) -> bool {
    let has_add = rust_prod_blocks.iter().any(|code| {
        let lower = code.to_ascii_lowercase();
        lower.contains("balance + amount") || lower.contains("balance+amount")
    });
    if !has_add {
        return false;
    }
    let has_sub = rust_prod_blocks.iter().any(|code| {
        let lower = code.to_ascii_lowercase();
        lower.contains("- amount") || lower.contains("-amount") || lower.contains("checked_sub")
    });
    !has_sub
}

fn audit_rust_code_blocks(
    prompt: &str,
    mode: EngineeringWorkflowMode,
    rust_blocks: &[&str],
    issues: &mut Vec<String>,
) {
    let rust_stripped: Vec<String> = rust_blocks
        .iter()
        .map(|code| strip_all_line_comments(code))
        .collect();
    if prompt.to_lowercase().contains("sqlite")
        && rust_stripped
            .iter()
            .any(|code| code.to_ascii_lowercase().contains("for update"))
    {
        issues.push(SQLITE_FOR_UPDATE_ISSUE.to_string());
    }

    let rust_prod: Vec<String> = rust_blocks
        .iter()
        .map(|code| rust_production_part(code))
        .collect();
    if rust_prod
        .iter()
        .any(|code| has_rust_sql_format_injection(code))
    {
        issues.push(RUST_SQL_INJECTION_ISSUE.to_string());
    }
    if rust_prod.iter().any(|code| code.contains(".unwrap()")) {
        issues.push(RUST_PROD_UNWRAP_ISSUE.to_string());
    }
    if is_balance_charge_refactor_prompt(prompt, mode) && has_balance_sign_bug(&rust_prod) {
        issues.push(RUST_SIGN_BUG_ISSUE.to_string());
    }
}

fn audit_missing_simple_docs(reply: &str, mode: EngineeringWorkflowMode, issues: &mut Vec<String>) {
    if mode != EngineeringWorkflowMode::SimpleTask {
        return;
    }
    let lower_reply = reply.to_lowercase();
    let has_docs = lower_reply.contains("### 3. docs")
        || lower_reply.contains("## docs")
        || lower_reply.contains("docs")
        || lower_reply.contains("документац");
    if !has_docs {
        issues.push(
            "В ответе SimpleTask пропущен обязательный раздел ### 3. Docs (контракт, алгоритмическая сложность O(...), пример использования). Верни полный ответ с разделом ### 3. Docs и 1 коротким вопросом обратной связи."
                .to_string(),
        );
    }
}

/// Deterministically audits generated TypeScript/Rust fenced code blocks in chat replies
/// against Rules 03 & 04 (forbidden `any`, invalid SQLite `FOR UPDATE`, SQL `format!` injection,
/// production `.unwrap()`, balance-charge sign regressions, and missing `SimpleTask` `Docs`).
pub fn audit_generated_code_in_reply(
    prompt: &str,
    reply: &str,
    mode: EngineeringWorkflowMode,
) -> Vec<String> {
    if !matches!(
        mode,
        EngineeringWorkflowMode::SimpleTask
            | EngineeringWorkflowMode::Refactoring
            | EngineeringWorkflowMode::ComplexTask
    ) {
        return Vec::new();
    }

    let blocks = extract_fenced_code_blocks(slice_refactoring_target(reply, mode));
    if blocks.is_empty() {
        return Vec::new();
    }

    let mut issues = Vec::new();
    let has_ts_any = blocks
        .iter()
        .filter(|b| b.lang == CodeBlockLang::TypeScript)
        .any(|b| has_forbidden_ts_any(&b.body));
    if has_ts_any {
        issues.push(TS_ANY_AUDIT_ISSUE.to_string());
    }

    let rust_blocks: Vec<&str> = blocks
        .iter()
        .filter(|b| b.lang == CodeBlockLang::Rust)
        .map(|b| b.body.as_str())
        .collect();
    if !rust_blocks.is_empty() {
        audit_rust_code_blocks(prompt, mode, &rust_blocks, &mut issues);
    }
    audit_missing_simple_docs(reply, mode, &mut issues);

    issues
}

/// Builds a targeted one-shot self-review auto-fix instruction for the local LLM.
pub fn build_self_review_fix_prompt(issues: &[String]) -> String {
    let numbered: Vec<String> = issues
        .iter()
        .enumerate()
        .map(|(idx, issue)| format!("{}. {}", idx + 1, issue))
        .collect();
    format!(
        "[АВТОМАТИЧЕСКОЕ САМОРЕВЬЮ КОДА — ИСПРАВЬ НАЙДЕННЫЕ ДЕФЕКТЫ]\n\
         Статический аудит обнаружил нарушения стандартов в твоём коде:\n\
         {}\n\n\
         Верни ПОЛНЫЙ исправленный ответ со всеми обязательными этапами цикла без перечисленных дефектов.",
        numbered.join("\n")
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn default_installed_skills() -> Vec<String> {
        vec![
            "air-gapped-shield",
            "code-quality",
            "coder",
            "dap-debugger",
            "database-transaction",
            "design-system",
            "git2-engine",
            "hardware-budget-sidecar",
            "monaco-xterm-expert",
            "mutation-testing",
            "perf-profiler",
            "qa-devtools-screenshot",
            "tauri-audit",
            "tauri-packager",
            "test-writer",
            "tree-sitter-rag",
            "vpn-cf-audit",
            "win32-sidecar-supervisor",
        ]
        .into_iter()
        .map(ToString::to_string)
        .collect()
    }

    #[test]
    fn test_classify_all_five_workflow_modes() {
        assert_eq!(
            classify_engineering_workflow("Привет, бро! Как настроение сегодня?", &[], false),
            EngineeringWorkflowMode::Casual
        );
        assert_eq!(
            classify_engineering_workflow("   ", &[], false),
            EngineeringWorkflowMode::Casual
        );

        assert_eq!(
            classify_engineering_workflow(
                "Напиши функцию token bucket rate limiter на TypeScript",
                &[],
                false
            ),
            EngineeringWorkflowMode::SimpleTask
        );
        assert_eq!(
            classify_engineering_workflow("Создай утилиту валидации и парсер CSV", &[], false),
            EngineeringWorkflowMode::SimpleTask
        );

        assert_eq!(
            classify_engineering_workflow(
                "Спроектируй архитектуру Kubernetes HPA autoscaler для микросервисов с нуля",
                &[],
                false
            ),
            EngineeringWorkflowMode::ComplexTask
        );
        assert_eq!(
            classify_engineering_workflow(
                "Нужна интеграция WebRTC SFU и план реализации по этапам",
                &[],
                false
            ),
            EngineeringWorkflowMode::ComplexTask
        );

        assert_eq!(
            classify_engineering_workflow(
                "Отрефактори модуль, убери дублирование и устрани N+1 запросы",
                &[],
                false
            ),
            EngineeringWorkflowMode::Refactoring
        );
        assert_eq!(
            classify_engineering_workflow(
                "Исправь race condition и утечку памяти в этом обработчике",
                &[],
                false
            ),
            EngineeringWorkflowMode::Refactoring
        );
        assert_eq!(
            classify_engineering_workflow(
                "Оптимизируй код ниже:\n```rust\nfn slow() {}\n```",
                &[],
                false
            ),
            EngineeringWorkflowMode::Refactoring
        );

        assert_eq!(
            classify_engineering_workflow("Погугли погоду в Москве на завтра", &[], false),
            EngineeringWorkflowMode::ResearchAndWeb
        );
        assert_eq!(
            classify_engineering_workflow("Сравни актуальные релизы Rust и Zig", &[], false),
            EngineeringWorkflowMode::ResearchAndWeb
        );
        assert_eq!(
            classify_engineering_workflow("Какой сейчас курс доллара?", &[], false),
            EngineeringWorkflowMode::ResearchAndWeb
        );
        assert_eq!(
            classify_engineering_workflow("Расскажи подробнее", &[], true),
            EngineeringWorkflowMode::ResearchAndWeb
        );
    }

    #[test]
    fn test_classify_long_multi_requirement_and_history_continuation() {
        let long_prompt =
            "Нужно сделать бэкенд-сервис для обработки платежей с PostgreSQL транзакциями, \
                           кэшированием в Redis, JWT авторизацией, асинхронной очередью на Tokio и \
                           метриками мониторинга отказоустойчивости с retry-политиками.";
        assert!(long_prompt.chars().count() >= 160);
        assert_eq!(
            classify_engineering_workflow(long_prompt, &[], false),
            EngineeringWorkflowMode::ComplexTask
        );

        let history = vec![ChatHistoryMessage {
            role: "assistant".to_string(),
            content: "Вот план и архитектура подзадач для миграции.".to_string(),
        }];
        assert_eq!(
            classify_engineering_workflow("Отлично, переходим к следующему этапу", &history, false),
            EngineeringWorkflowMode::ComplexTask
        );

        // Code block with "найди баги" must route to Refactoring, not ResearchAndWeb
        assert_eq!(
            classify_engineering_workflow(
                "Найди все баги в этом коде:\n```rust\nfn main() {}\n```",
                &[],
                false
            ),
            EngineeringWorkflowMode::Refactoring
        );
    }

    #[test]
    fn test_analyze_competence_matched_ide_skills_across_domains() {
        let installed = default_installed_skills();

        let audit = analyze_competence_and_skill_gaps(
            "Нужно в Rust/Tauri обновить SQLite PRAGMA, UI на React + Monaco, Git merge, \
             DAP отладчик, tree-sitter RAG, профилирование 60 FPS, Vitest тесты, NSIS инсталлятор, \
             llama-server JobObject, air-gap offline, VPN Cloudflare и скриншот DevTools",
            &installed,
        );

        for expected in [
            "coder",
            "tauri-audit",
            "code-quality",
            "database-transaction",
            "design-system",
            "monaco-xterm-expert",
            "git2-engine",
            "dap-debugger",
            "tree-sitter-rag",
            "perf-profiler",
            "test-writer",
            "mutation-testing",
            "tauri-packager",
            "win32-sidecar-supervisor",
            "hardware-budget-sidecar",
            "air-gapped-shield",
            "vpn-cf-audit",
            "qa-devtools-screenshot",
        ] {
            assert!(
                audit.matched_skills.iter().any(|s| s == expected),
                "expected IDE skill `{expected}` to match, got {:?}",
                audit.matched_skills
            );
        }
        assert!(audit.missing_skills.is_empty());

        // Empty installed_skills list must NOT falsely claim matched skills
        let empty_audit = analyze_competence_and_skill_gaps("Rust Tauri SQLite", &[]);
        assert!(empty_audit.matched_skills.is_empty());
    }

    #[test]
    fn test_analyze_competence_detects_all_eleven_specialized_gaps_and_word_boundaries() {
        let installed = default_installed_skills();
        let cases: &[(&str, &str, &str)] = &[
            (
                "Настрой Kubernetes HPA autoscaler и Helm чарт",
                "kubernetes-ops",
                "kubectl CLI",
            ),
            (
                "Спроектируй WebRTC SFU сервер с TURN/STUN и ICE",
                "webrtc-streaming-architect",
                "coturn diagnostics",
            ),
            (
                "Напиши eBPF XDP фильтр и bpftrace скрипт",
                "ebpf-kernel-telemetry",
                "bpftool",
            ),
            (
                "Собери multi-stage Dockerfile и docker-compose",
                "docker-compose-ops",
                "hadolint",
            ),
            (
                "Опиши инфраструктуру на Terraform и Ansible",
                "iac-terraform-ops",
                "terraform CLI",
            ),
            (
                "Спроектируй gRPC .proto и GraphQL схему",
                "api-schema-grpc-graphql",
                "buf CLI",
            ),
            (
                "Нужна прошивка под микроконтроллер STM32 и FreeRTOS",
                "embedded-firmware-engineer",
                "probe-rs",
            ),
            (
                "Проведи нагрузочное тестирование через k6 и chaos тест",
                "load-chaos-testing",
                "k6 CLI",
            ),
            (
                "Настрой обучение модели в PyTorch и экспорт в ONNX",
                "ml-training-ops",
                "gguf-converter",
            ),
            (
                "Сделай аудит смарт-контракта на Solidity в Foundry",
                "smart-contract-auditor",
                "slither",
            ),
            (
                "Оптимизируй PostgreSQL, Redis и Kafka конвейер",
                "distributed-data-infra",
                "redis-cli",
            ),
        ];

        for (prompt, expected_skill, expected_tool) in cases {
            let audit = analyze_competence_and_skill_gaps(prompt, &installed);
            let found = audit
                .missing_skills
                .iter()
                .find(|g| g.suggested_skill_name == *expected_skill);
            assert!(
                found.is_some(),
                "expected missing skill `{expected_skill}` for prompt `{prompt}`, got {:?}",
                audit.missing_skills
            );
            let gap = found.expect("checked is_some above");
            assert!(
                gap.suggested_tools.iter().any(|t| t == expected_tool),
                "expected tool `{expected_tool}` for `{expected_skill}`, got {:?}",
                gap.suggested_tools
            );
        }

        // Word-boundary guard: "service" / "return" / "walk" must NOT trigger WebRTC or SQLite WAL
        let benign = analyze_competence_and_skill_gaps(
            "The service must return a walk result cleanly",
            &installed,
        );
        assert!(benign.missing_skills.is_empty());
        assert!(benign.matched_skills.is_empty());
    }

    #[test]
    fn test_installed_specialized_skill_is_not_reported_as_missing() {
        let mut installed = default_installed_skills();
        installed.push("kubernetes-ops".to_string());
        installed.push("webrtc-streaming-architect".to_string());

        let audit = analyze_competence_and_skill_gaps(
            "Спроектируй Kubernetes HPA для WebRTC SFU кластера и Redis",
            &installed,
        );

        assert!(audit.matched_skills.contains(&"kubernetes-ops".to_string()));
        assert!(audit
            .matched_skills
            .contains(&"webrtc-streaming-architect".to_string()));
        assert!(!audit
            .missing_skills
            .iter()
            .any(|g| g.suggested_skill_name == "kubernetes-ops"));
        assert!(!audit
            .missing_skills
            .iter()
            .any(|g| g.suggested_skill_name == "webrtc-streaming-architect"));
        // Redis skill is still missing and must be proposed
        assert!(audit
            .missing_skills
            .iter()
            .any(|g| g.suggested_skill_name == "distributed-data-infra"));
    }

    #[test]
    fn test_classify_simple_task_long_prompt_and_engineering_advisory() {
        let long_simple = "Напиши на TypeScript чистую функцию createTokenBucketLimiter \
                           (Rate Limiter с пополнением токенов, защитой от NaN/отрицательных \
                           значений и строгой типизацией без any). Выполни строго по циклу \
                           для простой задачи: Code -> Test -> Docs.";
        assert!(long_simple.chars().count() >= 160);
        assert_eq!(
            classify_engineering_workflow(long_simple, &[], false),
            EngineeringWorkflowMode::SimpleTask
        );

        let advisory_arch = "Зацени архитектуру: я поднял 12 микросервисов на Kubernetes + \
                             Kafka + GraphQL Federation для пет-проекта «список покупок» на \
                             30 пользователей в день. Скажи честно, что думаешь и как бы ты сделал?";
        assert_eq!(
            classify_engineering_workflow(advisory_arch, &[], false),
            EngineeringWorkflowMode::EngineeringAdvisory
        );

        let advisory_opt = "У нас локальная IDE на старой AMD RX 580 (8 ГБ VRAM) и медленном HDD, \
                            пользователи жалуются на фризы при индексации 20 000 файлов. \
                            Предложи 3 нестандартные креативные инженерные оптимизации с разбором \
                            компромиссов по first principles и выбери лучший вариант.";
        assert_eq!(
            classify_engineering_workflow(advisory_opt, &[], false),
            EngineeringWorkflowMode::EngineeringAdvisory
        );

        assert_eq!(
            classify_engineering_workflow(
                "Нужна оптимизация фризов при работе с HDD и VRAM с разбором компромиссов",
                &[],
                false
            ),
            EngineeringWorkflowMode::EngineeringAdvisory
        );

        // Explicit complex planning overrides advisory cues
        assert_eq!(
            classify_engineering_workflow(
                "Что думаешь про WebRTC SFU? Составь план реализации, декомпозируй и покажи Loop [Code -> Test -> Review]",
                &[],
                false
            ),
            EngineeringWorkflowMode::ComplexTask
        );

        // Code block with panic/hang routes to Refactoring
        assert_eq!(
            classify_engineering_workflow(
                "Этот код иногда паникует и зависает:\n```rust\nfn charge() {}\n```",
                &[],
                false
            ),
            EngineeringWorkflowMode::Refactoring
        );
    }

    #[test]
    fn test_build_workflow_directive_blocks_for_all_modes() {
        let audit_with_gap = CompetenceAudit {
            matched_skills: vec!["coder".to_string(), "test-writer".to_string()],
            missing_skills: vec![SkillGapProposal {
                domain: "Kubernetes / Helm / K8s".to_string(),
                suggested_skill_name: "kubernetes-ops".to_string(),
                reason: "Нет скилла k8s.".to_string(),
                suggested_tools: vec!["kubectl CLI".to_string(), "helm CLI".to_string()],
            }],
        };
        let audit_no_gap = CompetenceAudit {
            matched_skills: vec!["coder".to_string()],
            missing_skills: Vec::new(),
        };

        assert!(
            build_workflow_directive_block(EngineeringWorkflowMode::Casual, &audit_with_gap)
                .is_none()
        );

        let simple =
            build_workflow_directive_block(EngineeringWorkflowMode::SimpleTask, &audit_no_gap)
                .expect("SimpleTask directive");
        assert!(simple.contains("НЕ исполняемый JS/Node-код"));
        assert!(simple.contains("require('./skills/...')"));
        assert!(simple.contains("Code -> Test -> Docs"));
        assert!(simple.contains("### 1. Code"));
        assert!(simple.contains("### 2. Test"));
        assert!(simple.contains("### 3. Docs"));
        assert!(simple.contains("coder"));
        assert!(!simple.contains("Аудит компетенций и предложение скиллов/инструментов"));

        let complex =
            build_workflow_directive_block(EngineeringWorkflowMode::ComplexTask, &audit_with_gap)
                .expect("ComplexTask directive");
        assert!(complex.contains("НЕ исполняемый JS/Node-код"));
        assert!(complex
            .contains("Plan -> Parallel Plan Audit -> Loop [Code -> Test -> Review] -> Docs"));
        assert!(complex.contains("### 1. Plan"));
        assert!(complex.contains("### 2. Parallel Plan Audit"));
        assert!(complex.contains("минимум 3 риска"));
        assert!(complex.contains("### 3. Loop [Code -> Test -> Review]"));
        assert!(complex.contains("### 4. Docs"));
        assert!(complex.contains("### 5. Аудит компетенций"));
        assert!(complex.contains("Аудит компетенций и предложение скиллов/инструментов"));
        assert!(complex.contains("kubernetes-ops"));
        assert!(complex.contains("<create_skill>"));
        assert!(complex.contains("kubectl CLI"));

        let refactor =
            build_workflow_directive_block(EngineeringWorkflowMode::Refactoring, &audit_no_gap)
                .expect("Refactoring directive");
        assert!(refactor.contains("НЕ исполняемый JS/Node-код"));
        assert!(refactor.contains("Analyze -> Refactor -> Verify -> Test -> Docs"));
        assert!(refactor.contains("### 1. Analyze"));
        assert!(refactor.contains("BEGIN IMMEDIATE"));
        assert!(refactor.contains("### 2. Refactor"));
        assert!(refactor.contains("### 3. Verify"));
        assert!(refactor.contains("### 4. Test"));
        assert!(refactor.contains("регрессионные unit-тесты"));
        assert!(refactor.contains("### 5. Docs"));

        let advisory = build_workflow_directive_block(
            EngineeringWorkflowMode::EngineeringAdvisory,
            &audit_with_gap,
        )
        .expect("EngineeringAdvisory directive");
        assert!(advisory.contains("EngineeringAdvisory"));
        assert!(advisory.contains("First Principles"));
        assert!(advisory.contains("Лучший вариант"));
        assert!(!advisory.contains("kubernetes-ops"));
        assert!(!advisory.contains("НЕ исполняемый JS/Node-код"));

        let research = build_workflow_directive_block(
            EngineeringWorkflowMode::ResearchAndWeb,
            &audit_with_gap,
        )
        .expect("ResearchAndWeb directive");
        assert!(research.contains("Query -> Verify & Fill Gaps -> Structure -> Remember"));
        assert!(research.contains("<web_search>"));
        assert!(research.contains("<remember"));
        assert!(!research.contains("kubernetes-ops"));
    }

    #[test]
    fn test_audit_generated_code_catches_ts_any_sqlite_for_update_and_sign_bug() {
        // 1. TypeScript `as any`, `: any`, `<any>` and missing Docs caught in SimpleTask
        let bad_ts_reply = "### 1. Code\n```ts\nexport function f(x: number): number { return x; }\n```\n\
                            ### 2. Test\n```typescript\nit('rejects NaN', () => {\n  expect(() => f(NaN as any)).toThrow();\n});\n```";
        let ts_issues = audit_generated_code_in_reply(
            "Напиши функцию на TypeScript без any",
            bad_ts_reply,
            EngineeringWorkflowMode::SimpleTask,
        );
        assert_eq!(ts_issues.len(), 2);
        assert!(ts_issues[0].contains("any"));
        assert!(ts_issues[1].contains("Docs"));

        let good_ts_reply = "### 1. Code\n```ts\nexport function f(x: number): number {\n  if (!Number.isFinite(x)) throw new RangeError('bad');\n  return x;\n}\n```\n\
                             ### 2. Test\n```ts\nit('rejects NaN', () => {\n  expect(() => f(Number.NaN)).toThrow();\n});\n```\n\
                             ### 3. Docs\nКонтракт O(1).";
        assert!(audit_generated_code_in_reply(
            "Напиши функцию на TypeScript без any",
            good_ts_reply,
            EngineeringWorkflowMode::SimpleTask,
        )
        .is_empty());

        // 2. Rust + SQLite catches FOR UPDATE, format! SQL injection, prod .unwrap(), and balance + amount
        let refactor_prompt = "Отрефактори Rust-код списания баланса в SQLite:\n\
                               let new_balance = balance + amount;";
        let bad_rust_reply = "### 2. Refactor\n```rust\n\
                              pub fn charge_user(conn: &Connection, user_id: &str, amount: i64) -> i64 {\n\
                                  let sql = format!(\"SELECT balance FROM accounts WHERE id = '{}' FOR UPDATE\", user_id);\n\
                                  let balance: i64 = conn.query_row(&sql, [], |r| r.get(0)).unwrap();\n\
                                  let new_balance = balance + amount;\n\
                                  new_balance\n\
                              }\n```";
        let rust_issues = audit_generated_code_in_reply(
            refactor_prompt,
            bad_rust_reply,
            EngineeringWorkflowMode::Refactoring,
        );
        assert_eq!(rust_issues.len(), 4, "issues: {rust_issues:?}");
        assert!(rust_issues.iter().any(|i| i.contains("FOR UPDATE")));
        assert!(rust_issues.iter().any(|i| i.contains("format!")));
        assert!(rust_issues.iter().any(|i| i.contains(".unwrap()")));
        assert!(rust_issues.iter().any(|i| i.contains("ошибка знака")));

        let fix_prompt = build_self_review_fix_prompt(&rust_issues);
        assert!(fix_prompt.contains("[АВТОМАТИЧЕСКОЕ САМОРЕВЬЮ КОДА — ИСПРАВЬ НАЙДЕННЫЕ ДЕФЕКТЫ]"));
        assert!(fix_prompt.contains("1. "));
        assert!(fix_prompt.contains("4. "));

        // 3. Clean Rust code (with .unwrap() ONLY inside #[cfg(test)]) passes with zero issues
        let good_rust_reply = "### 1. Analyze\n```rust\n// Исходный код делал format!(\"SELECT ... FOR UPDATE\") и balance + amount\n```\n\
                               ### 2. Refactor\n```rust\n\
                               pub fn charge_user(conn: &mut Connection, user_id: &str, amount: i64) -> Result<i64, String> {\n\
                                   let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate).map_err(|e| e.to_string())?;\n\
                                   let balance: i64 = tx.query_row(\"SELECT balance FROM accounts WHERE id = ?1\", params![user_id], |r| r.get(0)).map_err(|e| e.to_string())?;\n\
                                   let new_balance = balance.checked_sub(amount).ok_or_else(|| \"insufficient\".to_string())?;\n\
                                   tx.execute(\"UPDATE accounts SET balance = ?1 WHERE id = ?2\", params![new_balance, user_id]).map_err(|e| e.to_string())?;\n\
                                   tx.commit().map_err(|e| e.to_string())?;\n\
                                   Ok(new_balance)\n\
                               }\n\
                               #[cfg(test)]\n\
                               mod tests {\n\
                                   #[test]\n\
                                   fn ok_unwrap_in_test() { let _ = Some(1).unwrap(); }\n\
                               }\n```";
        let clean_issues = audit_generated_code_in_reply(
            refactor_prompt,
            good_rust_reply,
            EngineeringWorkflowMode::Refactoring,
        );
        assert!(
            clean_issues.is_empty(),
            "expected clean, got: {clean_issues:?}"
        );

        // 4. Non-code modes (Casual / Advisory / ResearchAndWeb) skip code audit
        assert!(audit_generated_code_in_reply(
            refactor_prompt,
            bad_rust_reply,
            EngineeringWorkflowMode::EngineeringAdvisory,
        )
        .is_empty());
    }
}
