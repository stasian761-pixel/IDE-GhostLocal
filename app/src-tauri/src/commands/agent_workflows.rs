use std::collections::{BTreeSet, HashMap};
use std::sync::LazyLock;

use regex::Regex;
use serde::{Deserialize, Serialize};

use crate::commands::agent_tools::{parse_agent_tool_calls, AgentToolCall};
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

const SKILLS_NO_EXEC_GUARD_WITH_FILES: &str =
    "ВАЖНО: скиллы из .agents/skills/ — это текстовые методички, НЕ исполняемый JS/Node-код! \
     КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО вызывать <run_command> с require('./skills/...') или node -e.\n\
     РЕЖИМ ЗАПИСИ ФАЙЛОВ АКТИВЕН: записывай реализацию и тесты в файлы проекта через `<write_file>`/`<edit_file>` \
     и НЕ дублируй полный текст записанных файлов повторно в чат — в сообщении дай краткий итог изменений, проверку и документацию.";

const SKILLS_NO_EXEC_GUARD_FILES_SHORT: &str =
    "ВАЖНО: скиллы из .agents/skills/ — это текстовые методички, НЕ исполняемый JS/Node-код! \
     КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО вызывать <run_command> с require('./skills/...') или node -e.";

const FILE_MUTATION_CODE_DIRECTIVE: &str = "\
[РЕЖИМ ЗАПИСИ ФАЙЛОВ НА ДИСК АКТИВЕН]
РЕЖИМ ЗАПИСИ ФАЙЛОВ НА ДИСК АКТИВЕН: НЕ пиши код Markdown-блоками в чат, НЕ дублируй полный текст записанных файлов и НЕ пиши разделы `### 1. Code` / `### 3. Docs` в чате! \
Сразу запиши ВСЕ необходимые файлы через `<write_file path=\"...\">...</write_file>` (например `<write_file path=\"Cargo.toml\">...</write_file>` и `<write_file path=\"src/lib.rs\">...</write_file>`). \
Создавай ТОЛЬКО запрошенные файлы (для библиотеки НЕ добавляй `[[bin]]`/`[[example]]`/`[[test]]`/`[[lib]]`/`src/main.rs` в `Cargo.toml`; если внешние крейты не запрошены — оставляй `[dependencies]` пустым, только `std`). \
Реализуй ТОЛЬКО запрошенные операции — НЕ плоди десятки однотипных вариантов методов (чтобы не было обрыва по лимиту токенов). \
Код держи чистым, компактным (100–180 строк) и 100% компилируемым: без `.unwrap()` в prod, без `const fn` для `.powf`/`.sqrt`/`.sin`/`.round`, без выдуманного `f64::checked_add`, для округления используй `10_f64.powi(digits as i32)`, единый `enum` ошибок с `Result<T, E>`. \
В Rust-структурах/ошибках для тестов ставь `#[derive(Debug, Clone, Copy, PartialEq)]` / `#[derive(Debug, Clone, PartialEq)]`, а внутри `#[cfg(test)] mod tests` импортируй через `use super::*;` (не по имени крейта) и разворачивай `Result` через `.expect(...)`. \
После закрывающих `</write_file>` напиши краткую сводку (3–5 строк).";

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
Перечисли ВСЕ баги и запахи кода: безопасность данных и SQL-инъекции (только параметризованные запросы), паники и необработанные ошибки, конкурентность и блокировки/дедлоки, нарушения строгой типизации, логические дефекты и инварианты предметной области, утечки ресурсов и гонки.
### 2. Refactor
ПОЛНЫЙ рабочий безопасный код со строгими типами, явной обработкой ошибок, безопасной работой с данными и конкурентностью и проверкой инвариантов предметной области.
### 3. Verify
Пошаговая проверка каждого найденного в Analyze бага — подтверди, как именно он закрыт.
### 4. Test
Конкретные регрессионные unit-тесты, ловящие исходные баги и граничные случаи.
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
    build_workflow_directive_block_with_mutations(mode, audit, false)
}

/// Builds a workflow directive block aligned with `allow_file_mutations`: when disk writes are
/// active, instructs the agent to write code/tests via `<write_file>` without duplicating full
/// file contents into chat prose.
pub fn build_workflow_directive_block_with_mutations(
    mode: EngineeringWorkflowMode,
    audit: &CompetenceAudit,
    allow_file_mutations: bool,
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

    let guarded = if allow_file_mutations
        && matches!(
            mode,
            EngineeringWorkflowMode::SimpleTask | EngineeringWorkflowMode::ComplexTask
        ) {
        format!("{SKILLS_NO_EXEC_GUARD_FILES_SHORT}\n\n{FILE_MUTATION_CODE_DIRECTIVE}")
    } else if allow_file_mutations {
        format!("{SKILLS_NO_EXEC_GUARD_WITH_FILES}\n\n{base}")
    } else {
        format!("{SKILLS_NO_EXEC_GUARD}\n\n{base}")
    };
    match format_competence_audit_block(audit) {
        Some(audit_block) => Some(format!("{guarded}\n\n{audit_block}")),
        None => Some(guarded),
    }
}

const UNSURE_OR_DELEGATING_MARKERS: &[&str] = &[
    "не знаю",
    "не уверен",
    "не уверена",
    "на твоё усмотрение",
    "на твое усмотрение",
    "предложи сам",
    "выбери сам",
    "выбирай сам",
    "решай сам",
    "как лучше",
    "как считаешь нужным",
    "сделай как лучше",
    "сам выбери",
    "посоветуй лучший",
    "не определился",
    "не определилась",
];

const SKIP_DISCOVERY_MARKERS: &[&str] = &[
    "делай сразу",
    "сразу создай",
    "без вопросов",
    "не спрашивай",
    "пропусти вопросы",
    "сразу запиши",
];

const DEEP_DISCOVERY_CREATION_MARKERS: &[&str] = &[
    "создай скилл",
    "создай мне скилл",
    "создай новый скилл",
    "спроектируй",
    "создай приложение",
    "сделай приложение",
    "сделай калькулятор",
    "создай калькулятор",
    "создай систему",
    "сделай систему",
    "создай модуль",
    "создай проект",
    "создай сервис",
    "сделай сервис",
    "создай бота",
    "создай игру",
];

const COMPLEX_CREATE_VERBS: &[&str] = &[
    "создай",
    "сделай",
    "напиши",
    "спроектируй",
    "построй",
    "разработай",
];

const COMPLEX_CREATION_NOUN_STEMS: &[&str] = &[
    "калькулятор",
    "приложен",
    "сервис",
    "проект",
    "систем",
    "архитектур",
    "скилл",
    "модуль",
    "компонент",
    "сайт",
    "плагин",
    "клиент",
];

const COMPLEX_CREATION_BOUNDED_NOUNS: &[&str] = &["бот", "бота", "боты", "игру", "игры", "игра"];

fn contains_unicode_word(lower: &str, word: &str) -> bool {
    for (idx, _) in lower.match_indices(word) {
        let before_ok = lower[..idx]
            .chars()
            .next_back()
            .is_none_or(|c| !c.is_alphanumeric() && c != '_');
        let after_ok = lower[idx + word.len()..]
            .chars()
            .next()
            .is_none_or(|c| !c.is_alphanumeric() && c != '_');
        if before_ok && after_ok {
            return true;
        }
    }
    false
}

/// Flexible check for complex artifact creation prompts even with intervening adjectives
/// (e.g. `"Создай инженерный калькулятор на Rust"`, `"Создай телеграм бота"`), while
/// avoiding false matches like `"работ"` / `"мигр"` or trivial `"Создай файл test.txt"`.
pub fn has_flexible_complex_creation_intent(lower: &str) -> bool {
    let has_verb = COMPLEX_CREATE_VERBS.iter().any(|v| lower.contains(v));
    if !has_verb {
        return false;
    }
    COMPLEX_CREATION_NOUN_STEMS
        .iter()
        .any(|n| lower.contains(n))
        || COMPLEX_CREATION_BOUNDED_NOUNS
            .iter()
            .any(|n| contains_unicode_word(lower, n))
}

/// Returns `true` when the user delegates engineering decisions or expresses uncertainty
/// (triggering Expert Decision Mode with First Principles justification).
pub fn is_user_unsure_or_delegating_decision(prompt: &str) -> bool {
    let lower = prompt.trim().to_lowercase();
    !lower.is_empty()
        && UNSURE_OR_DELEGATING_MARKERS
            .iter()
            .any(|m| lower.contains(m))
}

/// Returns `true` when the user explicitly asks to skip clarifying questions and act immediately.
pub fn has_explicit_skip_discovery_intent(prompt: &str) -> bool {
    let lower = prompt.trim().to_lowercase();
    !lower.is_empty() && SKIP_DISCOVERY_MARKERS.iter().any(|m| lower.contains(m))
}

fn strip_think_prefix_for_discovery(text: &str) -> &str {
    match text.rfind("</think>") {
        Some(idx) => text[idx + "</think>".len()..].trim(),
        None => text.trim(),
    }
}

fn is_discovery_assistant_reply(visible: &str) -> bool {
    let lower = visible.to_lowercase();
    const DISCOVERY_ASSISTANT_MARKERS: &[&str] = &[
        "уточн",
        "на твоё усмотрение",
        "на твое усмотрение",
        "утверждаем",
        "вопрос",
        "вот план",
        "план:",
        "план действий",
    ];
    if DISCOVERY_ASSISTANT_MARKERS
        .iter()
        .any(|m| lower.contains(m))
    {
        return true;
    }
    let q_count = visible.matches('?').count();
    let has_numbered_list = visible.contains("1.") && visible.contains("2.");
    q_count >= 2 || (q_count >= 1 && has_numbered_list)
}

fn is_creation_or_design_task_prompt(prompt: &str) -> bool {
    let trimmed = prompt.trim();
    if trimmed.is_empty() {
        return false;
    }
    let lower = trimmed.to_lowercase();
    if is_excluded_from_deep_discovery(trimmed, &lower) {
        return false;
    }
    has_flexible_complex_creation_intent(&lower)
        || DEEP_DISCOVERY_CREATION_MARKERS
            .iter()
            .any(|m| lower.contains(m))
        || lower.contains("спроектир")
        || lower.contains("скилл")
        || lower.contains("skill")
        || lower.contains("с нуля")
}

/// Detects whether the immediately preceding assistant turn actually conducted a clarifying
/// discovery or plan-confirmation round FOR a prior creation/design user request.
/// Rejects single-question feedback tails on weather or small-talk replies.
pub fn has_prior_discovery_round(history: &[ChatHistoryMessage]) -> bool {
    let Some((asst_idx, last_asst)) = history
        .iter()
        .enumerate()
        .rev()
        .find(|(_, m)| m.role == "assistant")
    else {
        return false;
    };
    let visible = strip_think_prefix_for_discovery(&last_asst.content);
    if !is_discovery_assistant_reply(visible) {
        return false;
    }
    let Some(prev_user) = history[..asst_idx].iter().rev().find(|m| m.role == "user") else {
        return false;
    };
    is_creation_or_design_task_prompt(&prev_user.content)
}

fn is_excluded_from_deep_discovery(prompt: &str, lower: &str) -> bool {
    if prompt.chars().count() >= 320 || prompt.contains("```") {
        return true;
    }
    const DETERMINISTIC_EXCLUSIONS: &[&str] = &[
        "удали",
        "удалить",
        "удаляй",
        "удалите",
        "убери файл",
        "delete file",
        "remove file",
        "переименуй",
        "перемести",
        "rename",
        "move file",
        "погод",
        "прогноз",
        "погугли",
        "найди в интернете",
        "курс ",
        "новост",
        "из вложения",
        "прикрепл",
        "по этому тз",
        "по файлу",
    ];
    DETERMINISTIC_EXCLUSIONS.iter().any(|m| lower.contains(m))
}

/// Determines whether Turn 1 of a complex/under-specified creation task should enter Deep Discovery
/// (analyze risks and ask 3–5 strong clarifying questions before writing files).
pub fn should_trigger_deep_discovery(
    prompt: &str,
    history: &[ChatHistoryMessage],
    is_skill_task: bool,
) -> bool {
    let trimmed = prompt.trim();
    if trimmed.is_empty()
        || has_explicit_skip_discovery_intent(trimmed)
        || is_user_unsure_or_delegating_decision(trimmed)
        || has_prior_discovery_round(history)
    {
        return false;
    }

    let lower = trimmed.to_lowercase();
    if is_excluded_from_deep_discovery(trimmed, &lower) {
        return false;
    }

    if is_skill_task
        || DEEP_DISCOVERY_CREATION_MARKERS
            .iter()
            .any(|m| lower.contains(m))
        || has_flexible_complex_creation_intent(&lower)
    {
        return true;
    }
    let has_create_verb = COMPLEX_CREATE_VERBS.iter().any(|v| lower.contains(v));
    has_create_verb && lower.contains("с нуля")
}

/// Builds the Turn-1 Deep Discovery directive that holds premature file creation and elicits
/// high-signal engineering clarifications (with an explicit delegation escape hatch).
pub fn build_deep_discovery_directive(target_filename: Option<&str>) -> String {
    let target_clause = match target_filename.map(str::trim).filter(|s| !s.is_empty()) {
        Some(name) => format!(
            "Целевой файл `{name}` запишешь на следующем шаге сразу после уточнений — СЕЙЧАС НЕ создавай поверхностную заглушку и НЕ выводи `<write_file>`/`<create_skill>`/`<create_dir>`!"
        ),
        None => "СЕЙЧАС НЕ создавай поверхностный файл-заглушку и НЕ выводи `<write_file>`/`<create_skill>`/`<create_dir>` на этом шаге!".to_string(),
    };
    format!(
        "[РЕЖИМ DEEP DISCOVERY — СНАЧАЛА ГЛУБОКИЙ РАЗБОР И УТОЧНЯЮЩИЕ ВОПРОСЫ]\n\
         1. {target_clause}\n\
         2. Кратко разбери суть проблемы и укажи 2–3 неочевидных инженерных риска/развилки этой предметной области.\n\
         3. Задай 3–5 конкретных, сильных наводящих вопросов с краткими вариантами в скобках (целевая платформа, данные/хранение, граничные случаи, требования безопасности/точности, глубина тестов).\n\
         4. Явно добавь в конце сообщения: «Если по какому-то пункту не уверен(а) — так и напиши («не знаю» / «на твоё усмотрение»), и я сам выберу оптимальный инженерный вариант с обоснованием, почему он лучше альтернатив.»"
    )
}

/// Builds the Turn-2 Expert Decision Mode directive when the user replies with uncertainty
/// or delegates architectural/product choices to the agent.
pub fn build_expert_decision_directive() -> String {
    "[РЕЖИМ EXPERT DECISION MODE — АВТОНОМНЫЙ ИНЖЕНЕРНЫЙ ВЫБОР ОТ FIRST PRINCIPLES]\n\
     Пользователь делегировал решение тебе («не знаю» / «на твоё усмотрение»).\n\
     1. Выбери наилучшее инженерное решение от First Principles (без воды и универсальных шаблонов).\n\
     2. Явно и лаконично обоснуй каждый ключевой выбор: почему именно этот стек/подход выигрывает у 1–2 конкретных альтернатив по надёжности, скорости, простоте и безопасности.\n\
     3. КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО повторять блок `Deep Discovery`! Сразу переходи к глубокой, детальной реализации и записи запрошенного файла/кода (БЕЗ повторных вопросов!).\n\
     4. В ЭТОМ ЖЕ ОТВЕТЕ сразу после краткого обоснования стека ОБЯЗАТЕЛЬНО выведи реальный XML-тег `<write_file path=\"...\">...</write_file>` (НЕ `<create_skill>`, если указано конкретное имя `.md`-файла в корне проекта!) с полным готовым документом (для скилла — с YAML frontmatter `---`, `name:`, `description:`, и БЕЗ служебных секций вроде `# Следующие улучшения` внутри тега). НИКОГДА не обрывай ответ фразой «Теперь создаю файл:» без самого тега!"
        .to_string()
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

const RUST_CONST_FN_FLOAT_ISSUE: &str =
    "В Rust-коде внутри `const fn` используются не-const float-методы (.powf/.sqrt/.sin/.round/.to_radians), которые не компилируются в Rust. Замени `const fn` на обычную `fn`.";

const RUST_SIGN_BUG_ISSUE: &str =
    "В рефакторинге списания баланса осталась ошибка знака (+ amount вместо вычитания - amount / checked_sub) и проверки недостатка средств.";

const RUST_FLOAT_CHECKED_ARITH_ISSUE: &str =
    "В Rust у f64/f32 НЕТ методов checked_add/checked_sub/checked_mul/checked_div! Выполняй обычную операцию (+, -, *, /) и проверяй result.is_finite().";

const RUST_ONE_POW_ROUNDING_ISSUE: &str =
    "В Rust-коде найдена опечатка округления 1_f64.powi(...) / 1.0_f64.powi(...) (1 в любой степени равен 1)! Замени на 10_f64.powi(digits as i32).";

const TRUNCATED_OR_UNBALANCED_WRITE_ISSUE: &str =
    "Обнаружен обрыв файла: незакрытый тег <write_file> или дисбаланс фигурных скобок `{` / `}` в записанном коде. Перепиши файл компактно с нуля (100–160 строк) со всеми закрытыми скобками, тегами </write_file> и unit-тестами.";

const COMBINATORIAL_METHOD_LOOP_ISSUE: &str =
    "Обнаружено комбинаторное зацикливание однотипных методов в файле (>= 8 функций с одинаковым длинным префиксом или повторяющимися сегментами в имени). Убери дублирующие варианты и оставь только запрошенный минимум операций и тесты.";

static FN_DEF_NAME_RE: LazyLock<Option<Regex>> =
    LazyLock::new(|| Regex::new(r"\b(?:fn|function)\s+([A-Za-z_][A-Za-z0-9_]*)\s*[<(]").ok());

static TS_METHOD_DEF_RE: LazyLock<Option<Regex>> = LazyLock::new(|| {
    Regex::new(
        r"(?m)^\s*(?:(?:public|private|protected|static|async|readonly)\s+)*([A-Za-z_][A-Za-z0-9_]*)\s*\(",
    )
    .ok()
});

static WRITE_FILE_OPEN_TAG_RE: LazyLock<Option<Regex>> = LazyLock::new(|| {
    Regex::new(r#"(?i)<write_file\s+[^>]*path\s*=\s*["']([^"']+)["'][^>]*>"#).ok()
});

const TS_CONTROL_KEYWORDS: &[&str] = &[
    "if",
    "for",
    "while",
    "switch",
    "catch",
    "return",
    "else",
    "constructor",
    "function",
];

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

fn lang_from_file_path(path: &str) -> Option<CodeBlockLang> {
    let lower = path.trim().to_ascii_lowercase();
    if lower.ends_with(".rs") {
        Some(CodeBlockLang::Rust)
    } else if lower.ends_with(".ts") || lower.ends_with(".tsx") || lower.ends_with(".js") {
        Some(CodeBlockLang::TypeScript)
    } else {
        None
    }
}

fn extract_write_file_code_blocks(reply: &str) -> Vec<FencedCodeBlock> {
    parse_agent_tool_calls(reply)
        .into_iter()
        .filter_map(|call| match call {
            AgentToolCall::WriteFile { path, content } => {
                lang_from_file_path(&path).map(|lang| FencedCodeBlock {
                    lang,
                    body: content,
                })
            }
            _ => None,
        })
        .collect()
}

fn has_rust_const_fn_non_const_float(prod_code: &str) -> bool {
    const NON_CONST_FLOAT_CALLS: &[&str] =
        &[".powf(", ".sqrt(", ".sin(", ".round(", ".to_radians("];
    let mut in_const_fn = false;
    let mut saw_body_brace = false;
    let mut brace_depth: i32 = 0;

    for line in prod_code.lines() {
        let trimmed = line.trim();
        if !in_const_fn && trimmed.contains("const fn ") {
            in_const_fn = true;
            saw_body_brace = false;
            brace_depth = 0;
        }
        if !in_const_fn {
            continue;
        }
        if NON_CONST_FLOAT_CALLS.iter().any(|call| line.contains(call)) {
            return true;
        }
        for ch in line.chars() {
            if ch == '{' {
                brace_depth += 1;
                saw_body_brace = true;
            } else if ch == '}' {
                brace_depth -= 1;
            }
        }
        if saw_body_brace && brace_depth <= 0 {
            in_const_fn = false;
        }
    }
    false
}

const DIRECT_FLOAT_CHECKED_PATS: &[&str] = &[
    "f64::checked_add(",
    "f64::checked_sub(",
    "f64::checked_mul(",
    "f64::checked_div(",
    "f32::checked_add(",
    "f32::checked_sub(",
    "f32::checked_mul(",
    "f32::checked_div(",
];

const FLOAT_ACCESSOR_CHECKED_PATS: &[&str] = &[
    ".get().checked_add(",
    ".get().checked_sub(",
    ".get().checked_mul(",
    ".get().checked_div(",
    ".value().checked_add(",
    ".value().checked_sub(",
    ".value().checked_mul(",
    ".value().checked_div(",
];

const FLOAT_TUPLE_CHECKED_PATS: &[&str] = &[
    ".0.checked_add(",
    ".0.checked_sub(",
    ".0.checked_mul(",
    ".0.checked_div(",
];

const GENERIC_CHECKED_ARITH_PATS: &[&str] = &[
    ".checked_add(",
    ".checked_sub(",
    ".checked_mul(",
    ".checked_div(",
];

const RUST_INT_TYPE_TOKENS: &[&str] =
    &["i64", "u64", "i32", "u32", "usize", "isize", "i128", "u128"];

fn has_rust_float_checked_arith(code: &str) -> bool {
    if DIRECT_FLOAT_CHECKED_PATS.iter().any(|p| code.contains(p)) {
        return true;
    }
    let mentions_float = code.contains("f64") || code.contains("f32");
    if !mentions_float {
        return false;
    }
    if FLOAT_ACCESSOR_CHECKED_PATS.iter().any(|p| code.contains(p)) {
        return true;
    }
    if (code.contains("(f64)") || code.contains("(pub f64)"))
        && FLOAT_TUPLE_CHECKED_PATS.iter().any(|p| code.contains(p))
    {
        return true;
    }
    let has_any_checked = GENERIC_CHECKED_ARITH_PATS.iter().any(|p| code.contains(p));
    let has_int_type = RUST_INT_TYPE_TOKENS.iter().any(|t| code.contains(t));
    has_any_checked && !has_int_type
}

fn has_rust_one_pow_rounding_typo(code: &str) -> bool {
    const TYPOS: &[&str] = &[
        "1_f64.powi(",
        "1.0_f64.powi(",
        "1_f64.powf(",
        "1.0_f64.powf(",
    ];
    let bytes = code.as_bytes();
    for pat in TYPOS {
        let mut from = 0usize;
        while let Some(rel) = code[from..].find(pat) {
            let abs = from + rel;
            let prev_ok = abs == 0 || {
                let b = bytes[abs - 1];
                !b.is_ascii_digit() && b != b'.'
            };
            if prev_ok {
                return true;
            }
            from = abs + pat.len();
        }
    }
    false
}

fn audit_rust_prod_patterns(rust_prod: &[String], issues: &mut Vec<String>) {
    if rust_prod
        .iter()
        .any(|code| has_rust_sql_format_injection(code))
    {
        issues.push(RUST_SQL_INJECTION_ISSUE.to_string());
    }
    if rust_prod.iter().any(|code| code.contains(".unwrap()")) {
        issues.push(RUST_PROD_UNWRAP_ISSUE.to_string());
    }
    if rust_prod
        .iter()
        .any(|code| has_rust_const_fn_non_const_float(code))
    {
        issues.push(RUST_CONST_FN_FLOAT_ISSUE.to_string());
    }
    if rust_prod
        .iter()
        .any(|code| has_rust_float_checked_arith(code))
    {
        issues.push(RUST_FLOAT_CHECKED_ARITH_ISSUE.to_string());
    }
    if rust_prod
        .iter()
        .any(|code| has_rust_one_pow_rounding_typo(code))
    {
        issues.push(RUST_ONE_POW_ROUNDING_ISSUE.to_string());
    }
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
    let mentions_sqlite = prompt.to_lowercase().contains("sqlite")
        || rust_stripped.iter().any(|code| {
            let lower = code.to_ascii_lowercase();
            lower.contains("rusqlite") || lower.contains("sqlite")
        });
    if mentions_sqlite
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
    audit_rust_prod_patterns(&rust_prod, issues);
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

fn strip_think_prefix_for_audit(reply: &str) -> &str {
    match reply.rfind("</think>") {
        Some(idx) => &reply[idx + "</think>".len()..],
        None => reply,
    }
}

fn has_unclosed_write_file_tag(reply: &str) -> bool {
    let visible = strip_think_prefix_for_audit(reply);
    let Some(re) = WRITE_FILE_OPEN_TAG_RE.as_ref() else {
        return false;
    };
    let opens: Vec<usize> = re.find_iter(visible).map(|m| m.end()).collect();
    if opens.is_empty() {
        return false;
    }
    let lower = visible.to_ascii_lowercase();
    let close_count = lower.matches("</write_file>").count();
    if opens.len() > close_count {
        return true;
    }
    opens
        .last()
        .is_some_and(|&end_idx| !lower[end_idx..].contains("</write_file>"))
}

fn try_skip_rust_raw_string(bytes: &[u8], start: usize) -> Option<usize> {
    if start > 0 && (bytes[start - 1].is_ascii_alphanumeric() || bytes[start - 1] == b'_') {
        return None;
    }
    let after_prefix = match (bytes.get(start), bytes.get(start + 1)) {
        (Some(b'r'), _) => start + 1,
        (Some(b'b' | b'c'), Some(b'r')) => start + 2,
        _ => return None,
    };
    let mut i = after_prefix;
    while bytes.get(i) == Some(&b'#') {
        i += 1;
    }
    if bytes.get(i) != Some(&b'"') {
        return None;
    }
    let hash_count = i - after_prefix;
    let mut j = i + 1;
    while j < bytes.len() {
        if bytes[j] == b'"' {
            let end = j + 1 + hash_count;
            if bytes
                .get(j + 1..end)
                .is_some_and(|s| s.iter().all(|&b| b == b'#'))
            {
                return Some(end);
            }
        }
        j += 1;
    }
    Some(bytes.len())
}

fn skip_quoted_literal(bytes: &[u8], start: usize, quote: u8) -> usize {
    let mut i = start + 1;
    while i < bytes.len() {
        if bytes[i] == b'\\' {
            i = (i + 2).min(bytes.len());
            continue;
        }
        if bytes[i] == quote {
            return i + 1;
        }
        i += 1;
    }
    bytes.len()
}

fn try_skip_rust_char_literal(bytes: &[u8], start: usize) -> Option<usize> {
    let next = *bytes.get(start + 1)?;
    if next == b'\\' {
        let limit = (start + 12).min(bytes.len());
        let mut i = start + 2;
        while i < limit {
            if bytes[i] == b'\n' {
                return None;
            }
            if bytes[i] == b'\'' {
                return Some(i + 1);
            }
            i += 1;
        }
        return None;
    }
    let ch_len = std::str::from_utf8(&bytes[start + 1..])
        .ok()
        .and_then(|s| s.chars().next())
        .map(char::len_utf8)?;
    let close = start + 1 + ch_len;
    (bytes.get(close) == Some(&b'\'')).then_some(close + 1)
}

fn skip_comment_if_present(bytes: &[u8], i: usize) -> Option<usize> {
    if bytes.get(i) != Some(&b'/') {
        return None;
    }
    if bytes.get(i + 1) == Some(&b'/') {
        let mut j = i + 2;
        while j < bytes.len() && bytes[j] != b'\n' {
            j += 1;
        }
        return Some(j);
    }
    if bytes.get(i + 1) != Some(&b'*') {
        return None;
    }
    let mut j = i + 2;
    while j + 1 < bytes.len() {
        if bytes[j] == b'*' && bytes[j + 1] == b'/' {
            return Some(j + 2);
        }
        j += 1;
    }
    Some(bytes.len())
}

fn has_unbalanced_curly_braces(code: &str, lang: CodeBlockLang) -> bool {
    let bytes = code.as_bytes();
    let mut i = 0usize;
    let mut stack: Vec<u8> = Vec::new();
    while i < bytes.len() {
        if let Some(after_comment) = skip_comment_if_present(bytes, i) {
            i = after_comment;
            continue;
        }
        if lang == CodeBlockLang::Rust {
            if let Some(after_raw) = try_skip_rust_raw_string(bytes, i) {
                i = after_raw;
                continue;
            }
        }
        match bytes[i] {
            b'"' => i = skip_quoted_literal(bytes, i, b'"'),
            b'`' if lang == CodeBlockLang::TypeScript => i = skip_quoted_literal(bytes, i, b'`'),
            b'\'' if lang == CodeBlockLang::TypeScript => i = skip_quoted_literal(bytes, i, b'\''),
            b'\'' => i = try_skip_rust_char_literal(bytes, i).unwrap_or(i + 1),
            b'{' => {
                stack.push(b'}');
                i += 1;
            }
            b'(' => {
                stack.push(b')');
                i += 1;
            }
            b'[' => {
                stack.push(b']');
                i += 1;
            }
            b'}' | b')' | b']' => {
                if stack.pop() != Some(bytes[i]) {
                    return true;
                }
                i += 1;
            }
            _ => i += 1,
        }
    }
    !stack.is_empty()
}

fn has_repeating_underscore_segments(name: &str) -> bool {
    if name.starts_with("test_") || name.matches('_').count() < 5 {
        return false;
    }
    let mut seen: BTreeSet<&str> = BTreeSet::new();
    for seg in name.split('_').filter(|s| s.len() >= 3) {
        if !seen.insert(seg) {
            return true;
        }
    }
    false
}

fn collect_defined_function_names(code: &str, lang: CodeBlockLang) -> Vec<String> {
    let scope = if lang == CodeBlockLang::Rust {
        rust_production_part(code)
    } else {
        code.to_string()
    };
    let mut names = Vec::new();
    if let Some(re) = FN_DEF_NAME_RE.as_ref() {
        for cap in re.captures_iter(&scope) {
            if let Some(m) = cap.get(1) {
                names.push(m.as_str().to_string());
            }
        }
    }
    if lang == CodeBlockLang::TypeScript {
        if let Some(re) = TS_METHOD_DEF_RE.as_ref() {
            for cap in re.captures_iter(&scope) {
                if let Some(m) = cap.get(1) {
                    let s = m.as_str();
                    if !TS_CONTROL_KEYWORDS.contains(&s) {
                        names.push(s.to_string());
                    }
                }
            }
        }
    }
    names
}

fn has_combinatorial_method_loop(code: &str, lang: CodeBlockLang) -> bool {
    let names = collect_defined_function_names(code, lang);
    let mut prefix_counts: HashMap<String, usize> = HashMap::new();
    for name in &names {
        let lower = name.to_ascii_lowercase();
        if has_repeating_underscore_segments(&lower) {
            return true;
        }
        if lower.starts_with("test_") || lower.len() < 10 {
            continue;
        }
        let prefix: String = lower.chars().take(10).collect();
        let count = prefix_counts.entry(prefix).or_insert(0);
        *count += 1;
        if *count >= 8 {
            return true;
        }
    }
    false
}

fn normalize_cargo_rel_path(path: &str) -> String {
    path.trim()
        .replace('\\', "/")
        .trim_start_matches("./")
        .trim_start_matches('/')
        .to_ascii_lowercase()
}

fn extract_bin_paths_from_cargo_toml(content: &str, cargo_dir: &str) -> Vec<String> {
    let mut in_bin = false;
    let mut bin_paths = Vec::new();
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') {
            in_bin = matches!(
                trimmed,
                "[[bin]]" | "[[example]]" | "[[test]]" | "[[bench]]"
            );
            continue;
        }
        if !in_bin {
            continue;
        }
        let Some((lhs, rhs)) = trimmed.split_once('=') else {
            continue;
        };
        if lhs.trim() != "path" {
            continue;
        }
        let raw_val = rhs
            .split('#')
            .next()
            .unwrap_or("")
            .trim()
            .trim_matches(|c| c == '"' || c == '\'');
        if raw_val.is_empty() {
            continue;
        }
        let norm = normalize_cargo_rel_path(raw_val);
        let full = if cargo_dir.is_empty() {
            norm
        } else {
            format!("{cargo_dir}/{norm}")
        };
        bin_paths.push(full);
    }
    bin_paths
}

fn find_phantom_cargo_bin_paths(reply: &str) -> Vec<String> {
    let writes: Vec<(String, String)> = parse_agent_tool_calls(reply)
        .into_iter()
        .filter_map(|call| match call {
            AgentToolCall::WriteFile { path, content } => {
                Some((normalize_cargo_rel_path(&path), content))
            }
            _ => None,
        })
        .collect();
    if writes.is_empty() {
        return Vec::new();
    }
    let written_set: BTreeSet<&str> = writes.iter().map(|(p, _)| p.as_str()).collect();
    let mut missing = Vec::new();
    for (path, content) in &writes {
        let is_cargo = path == "cargo.toml" || path.ends_with("/cargo.toml");
        if !is_cargo {
            continue;
        }
        let dir = path.rsplit_once('/').map(|(d, _)| d).unwrap_or("");
        for bin_path in extract_bin_paths_from_cargo_toml(content, dir) {
            if !written_set.contains(bin_path.as_str()) {
                missing.push(bin_path);
            }
        }
    }
    missing
}

fn audit_write_file_structural_integrity(
    reply: &str,
    write_blocks: &[FencedCodeBlock],
    issues: &mut Vec<String>,
) {
    let has_truncation = has_unclosed_write_file_tag(reply)
        || write_blocks
            .iter()
            .any(|b| has_unbalanced_curly_braces(&b.body, b.lang));
    if has_truncation {
        issues.push(TRUNCATED_OR_UNBALANCED_WRITE_ISSUE.to_string());
    }
    if write_blocks.iter().any(|b| {
        has_combinatorial_method_loop(&b.body, b.lang)
            || has_single_line_repetition_runaway(&b.body)
    }) {
        issues.push(COMBINATORIAL_METHOD_LOOP_ISSUE.to_string());
    }
    let phantom_bins = find_phantom_cargo_bin_paths(reply);
    if !phantom_bins.is_empty() {
        issues.push(format!(
            "В Cargo.toml объявлена секция `[[bin]]`/`[[example]]`/`[[test]]` с отсутствующим файлом ({}), который не создан через `<write_file>`. Убери лишнюю секцию из `Cargo.toml` (для библиотеки она не нужна) или создай указанный файл.",
            phantom_bins.join(", ")
        ));
    }
    let has_invalid_double_lib = parse_agent_tool_calls(reply).into_iter().any(|call| {
        matches!(call, AgentToolCall::WriteFile { path, content }
            if (normalize_cargo_rel_path(&path) == "cargo.toml"
                || normalize_cargo_rel_path(&path).ends_with("/cargo.toml"))
                && content.lines().any(|l| l.trim() == "[[lib]]"))
    });
    if has_invalid_double_lib {
        issues.push(
            "В Cargo.toml указано невалидное `[[lib]]` вместо `[lib]` (в Cargo `[lib]` — одиночная таблица, а не массив). Замени `[[lib]]` на `[lib]` или убери секцию."
                .to_string(),
        );
    }
}

/// Max size of a healthy `<write_file>` body kept verbatim in fix turns (~180 lines).
const MAX_HEALTHY_WRITE_BODY_CHARS: usize = 7000;
const RUNAWAY_LINE_MIN_CHARS: usize = 600;
const RUNAWAY_WINDOW_CHARS: usize = 32;
const RUNAWAY_MIN_REPEATS: usize = 3;

fn char_window_at(line: &str, start_char: usize, len: usize) -> Option<&str> {
    let mut indices = line.char_indices().map(|(i, _)| i).skip(start_char);
    let begin = indices.next()?;
    let end = line[begin..]
        .char_indices()
        .nth(len)
        .map(|(i, _)| begin + i)
        .unwrap_or(line.len());
    (line[begin..end].chars().count() == len).then(|| &line[begin..end])
}

fn line_has_repetition_runaway(line: &str) -> bool {
    let char_len = line.chars().count();
    if char_len <= RUNAWAY_LINE_MIN_CHARS {
        return false;
    }
    [char_len / 4, char_len / 2, (char_len * 3) / 4]
        .into_iter()
        .filter_map(|start| char_window_at(line, start, RUNAWAY_WINDOW_CHARS))
        .filter(|w| !w.trim().is_empty())
        .any(|w| line.matches(w).count() >= RUNAWAY_MIN_REPEATS)
}

/// Detects a single-line degenerate generation loop: a line longer than 600 chars where a
/// 32-char fragment taken from its body repeats at least 3 times (e.g. `else { ... } else { ... }`).
pub fn has_single_line_repetition_runaway(body: &str) -> bool {
    body.lines().any(line_has_repetition_runaway)
}

/// Returns `true` when a written code file is structurally broken (unbalanced braces,
/// combinatorial method loop, or single-line repetition runaway) and must not overwrite a
/// previously healthy file on disk.
pub fn is_write_file_structurally_broken(path: &str, body: &str) -> bool {
    if has_single_line_repetition_runaway(body) {
        return true;
    }
    lang_from_file_path(path).is_some_and(|lang| {
        has_unbalanced_curly_braces(body, lang) || has_combinatorial_method_loop(body, lang)
    })
}

/// Returns `true` when an assistant reply contains an unclosed `<write_file>` tag or any
/// structurally broken `<write_file>` body; such replies must never overwrite healthy files.
pub fn reply_has_broken_write_file(reply: &str) -> bool {
    if has_unclosed_write_file_tag(reply) {
        return true;
    }
    parse_agent_tool_calls(strip_think_prefix_for_audit(reply))
        .into_iter()
        .any(|call| match call {
            AgentToolCall::WriteFile { path, content } => {
                is_write_file_structurally_broken(&path, &content)
            }
            _ => false,
        })
}

fn should_compact_write_file_body(path: &str, body: &str, is_unclosed: bool) -> bool {
    is_unclosed
        || body.chars().count() > MAX_HEALTHY_WRITE_BODY_CHARS
        || is_write_file_structurally_broken(path, body)
}

fn compact_write_file_blocks_in_visible(visible: &str) -> String {
    let Some(re) = WRITE_FILE_OPEN_TAG_RE.as_ref() else {
        return visible.chars().take(2000).collect();
    };
    let mut out = String::new();
    let mut cursor = 0usize;
    while let Some(cap) = re.captures(&visible[cursor..]) {
        let (Some(full_m), Some(path_m)) = (cap.get(0), cap.get(1)) else {
            break;
        };
        let open_start = cursor + full_m.start();
        let body_start = cursor + full_m.end();
        out.push_str(&visible[cursor..open_start]);
        let path = path_m.as_str().trim();
        let rest = &visible[body_start..];
        let close_rel = rest.to_ascii_lowercase().find("</write_file>");
        let (body, next_cursor, is_unclosed) = match close_rel {
            Some(rel) => (
                &rest[..rel],
                body_start + rel + "</write_file>".len(),
                false,
            ),
            None => (rest, visible.len(), true),
        };
        if should_compact_write_file_body(path, body, is_unclosed) {
            let head: String = body.trim_start().chars().take(500).collect();
            out.push_str(&format!(
                "<write_file path=\"{path}\">\n{head}\n... [файл усечён из-за обрыва/зацикливания — перепиши этот файл компактно с нуля]\n</write_file>"
            ));
        } else {
            out.push_str(&visible[open_start..next_cursor]);
        }
        cursor = next_cursor;
    }
    if cursor < visible.len() {
        out.push_str(&visible[cursor..]);
    }
    out
}

/// Compacts ONLY truncated, brace-unbalanced, method-looped, single-line-runaway, or oversized
/// (`> 7000` chars) `<write_file>` bodies before feeding the reply back into self-review or
/// compiler-fix retry turns. Healthy files stay verbatim so the model can see every line the
/// compiler points at, while broken loops no longer re-prime small local models.
pub fn sanitize_assistant_reply_for_fix_turn(reply: &str) -> String {
    let visible = strip_think_prefix_for_audit(reply).trim();
    let has_write_tag = visible.to_ascii_lowercase().contains("<write_file");
    if !has_write_tag {
        if visible.chars().count() <= 4000 {
            return visible.to_string();
        }
        let head: String = visible.chars().take(2000).collect();
        return format!("{head}\n... [ответ усечён из-за превышения длины]");
    }
    let has_broken_or_oversized =
        parse_agent_tool_calls(visible)
            .into_iter()
            .any(|call| match call {
                AgentToolCall::WriteFile { path, content } => {
                    should_compact_write_file_body(&path, &content, false)
                }
                _ => false,
            });
    let needs_compact = has_unclosed_write_file_tag(visible) || has_broken_or_oversized;
    if !needs_compact {
        return visible.to_string();
    }
    compact_write_file_blocks_in_visible(visible)
}

fn collect_auditable_code_blocks(
    reply: &str,
    mode: EngineeringWorkflowMode,
) -> (Vec<FencedCodeBlock>, Vec<FencedCodeBlock>) {
    let write_blocks = extract_write_file_code_blocks(reply);
    let is_code_mode = matches!(
        mode,
        EngineeringWorkflowMode::SimpleTask
            | EngineeringWorkflowMode::Refactoring
            | EngineeringWorkflowMode::ComplexTask
    );
    if !is_code_mode && write_blocks.is_empty() {
        return (Vec::new(), Vec::new());
    }
    let mut fenced_and_write = if is_code_mode {
        extract_fenced_code_blocks(slice_refactoring_target(reply, mode))
    } else {
        Vec::new()
    };
    fenced_and_write.extend(write_blocks.iter().map(|b| FencedCodeBlock {
        lang: b.lang,
        body: b.body.clone(),
    }));
    (fenced_and_write, write_blocks)
}

/// Deterministically audits generated TypeScript/Rust fenced code blocks AND `<write_file>` bodies
/// in chat replies against Rules 03 & 04. When `allow_file_mutations` is `true`, chat-only
/// `### 3. Docs` sections are NOT required.
pub fn audit_generated_code_in_reply_with_options(
    prompt: &str,
    reply: &str,
    mode: EngineeringWorkflowMode,
    allow_file_mutations: bool,
) -> Vec<String> {
    let (blocks, write_blocks) = collect_auditable_code_blocks(reply, mode);
    let mut issues = Vec::new();
    let visible = strip_think_prefix_for_audit(reply);
    let has_write_syntax = visible.to_ascii_lowercase().contains("<write_file");
    if has_write_syntax || !write_blocks.is_empty() {
        audit_write_file_structural_integrity(reply, &write_blocks, &mut issues);
    }
    if blocks.is_empty() {
        return issues;
    }
    if blocks
        .iter()
        .filter(|b| b.lang == CodeBlockLang::TypeScript)
        .any(|b| has_forbidden_ts_any(&b.body))
    {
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
    if !allow_file_mutations && write_blocks.is_empty() {
        audit_missing_simple_docs(reply, mode, &mut issues);
    }
    issues
}

/// Backward-compatible wrapper auditing chat replies with `allow_file_mutations = false`.
pub fn audit_generated_code_in_reply(
    prompt: &str,
    reply: &str,
    mode: EngineeringWorkflowMode,
) -> Vec<String> {
    audit_generated_code_in_reply_with_options(prompt, reply, mode, false)
}

const COMPILER_OUTPUT_MAX_CHARS: usize = 2800;

/// Builds a compact one-shot self-fix prompt after a real `cargo test` failure, safely truncating
/// `compiler_output` to 2800 Unicode scalar values (enough for rustc `help:` hints) and requiring
/// targeted multi-line `<write_file>` updates.
pub fn build_compiler_error_fix_prompt(compiler_output: &str) -> String {
    let trimmed = compiler_output.trim();
    let snippet: String = trimmed.chars().take(COMPILER_OUTPUT_MAX_CHARS).collect();
    let truncated_note = if trimmed.chars().count() > COMPILER_OUTPUT_MAX_CHARS {
        "\n... (вывод компилятора усечён до 2800 символов)"
    } else {
        ""
    };
    format!(
        "[ОШИБКА КОМПИЛЯЦИИ / ТЕСТОВ `cargo test` — ИСПРАВЬ ТОЛЬКО СЛОМАННЫЕ ФАЙЛЫ]\n\
         Реальный запуск `cargo test` завершился с ошибкой:\n\
         ```\n{snippet}{truncated_note}\n```\n\n\
         Для точечных ошибок в 1–5 строках ПРЕДПОЧИТАЙ хирургическую правку через \
         `<edit_file path=\"...\"><search>точные старые строки</search><replace>исправленные строки</replace></edit_file>`, \
         НЕ переписывай весь уже компилирующийся файл с нуля (чтобы не внести новые ошибки в рабочий код)! \
         Используй `<write_file path=\"...\">...</write_file>` только если нужно переписать файл целиком \
         (например при `unclosed delimiter` или `can't find bin`: компактно 100–160 строк, без `.unwrap()` в prod, \
         без `const fn` для float-методов, без `f64::checked_add`, округление через `10_f64.powi(digits as i32)`, \
         без лишнего `[[bin]]` в `Cargo.toml`). \
         Пиши обычный многострочный читаемый код (каждый оператор с новой строки, НЕ сжимай файл в одну строку!). \
         Применяй точные подсказки `help:` из вывода компилятора. \
         Без длинных объяснений!"
    )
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
         Верни ПОЛНЫЙ исправленный ответ со всеми обязательными этапами цикла без перечисленных дефектов. \
         Если в исходном ответе использовались теги `<write_file path=\"...\">`, обязательно верни обновлённые теги `<write_file>` с исправленным кодом!",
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
        assert!(refactor.contains("инварианты предметной области"));
        assert!(!refactor.contains("SELECT ... FOR UPDATE"));
        assert!(!refactor.contains("MutexGuard"));
        assert!(!refactor.contains("balance + amount"));
        assert!(refactor.contains("### 2. Refactor"));
        assert!(refactor.contains("### 3. Verify"));
        assert!(refactor.contains("### 4. Test"));
        assert!(refactor.contains("регрессионные unit-тесты"));
        assert!(refactor.contains("### 5. Docs"));

        // When file mutations are enabled, workflow directive aligns with <write_file> and omits chat duplication
        let simple_mut = build_workflow_directive_block_with_mutations(
            EngineeringWorkflowMode::SimpleTask,
            &audit_no_gap,
            true,
        )
        .expect("SimpleTask mutation directive");
        assert!(simple_mut.contains("РЕЖИМ ЗАПИСИ ФАЙЛОВ НА ДИСК АКТИВЕН"));
        assert!(simple_mut.contains("НЕ дублируй полный текст записанных файлов"));
        assert!(simple_mut.contains("НЕ пиши разделы `### 1. Code` / `### 3. Docs`"));
        assert!(simple_mut.contains("10_f64.powi(digits as i32)"));
        assert!(simple_mut.contains("use super::*;"));
        assert!(simple_mut.contains("#[derive(Debug, Clone, PartialEq)]"));
        assert!(!simple_mut.contains("пиши весь код, тесты и анализ напрямую в ответе!"));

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

        // 4. Non-code modes (Casual / Advisory / ResearchAndWeb) skip fenced-only code audit
        assert!(audit_generated_code_in_reply(
            refactor_prompt,
            bad_rust_reply,
            EngineeringWorkflowMode::EngineeringAdvisory,
        )
        .is_empty());
    }

    #[test]
    fn test_audit_generated_code_scans_write_file_rust_const_fn_unwrap_sql_and_ts_any() {
        let bad_rust_write = r#"Создаю калькулятор:
<write_file path="src/calc.rs">
pub const fn hypotenuse(a: f64, b: f64) -> f64 {
    (a.powf(2.0) + b.powf(2.0)).sqrt()
}

pub fn parse_and_query(conn: &rusqlite::Connection, id: &str) -> i64 {
    let q = format!("SELECT val FROM calc WHERE id = '{}' FOR UPDATE", id);
    conn.query_row(&q, [], |r| r.get(0)).unwrap()
}
</write_file>"#;

        let issues = audit_generated_code_in_reply(
            "Сделай калькулятор на Rust",
            bad_rust_write,
            EngineeringWorkflowMode::SimpleTask,
        );
        assert!(
            issues.iter().any(|i| i.contains("const fn")),
            "expected const fn float issue, got: {issues:?}"
        );
        assert!(
            issues.iter().any(|i| i.contains(".unwrap()")),
            "expected prod unwrap issue, got: {issues:?}"
        );
        assert!(
            issues.iter().any(|i| i.contains("format!")),
            "expected SQL format! issue, got: {issues:?}"
        );
        assert!(
            issues.iter().any(|i| i.contains("FOR UPDATE")),
            "expected FOR UPDATE issue, got: {issues:?}"
        );

        // Clean Rust <write_file> (normal fn with float methods + .unwrap() ONLY inside #[cfg(test)]) passes
        let clean_rust_write = r#"<write_file path="src/calc.rs">
pub fn hypotenuse(a: f64, b: f64) -> f64 {
    (a.powf(2.0) + b.powf(2.0)).sqrt().round()
}
pub fn sin_deg(deg: f64) -> f64 {
    deg.to_radians().sin()
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn test_hyp() {
        let v: f64 = "5.0".parse().unwrap();
        assert_eq!(hypotenuse(3.0, 4.0), v);
    }
}
</write_file>"#;
        let clean_issues = audit_generated_code_in_reply(
            "Сделай калькулятор на Rust",
            clean_rust_write,
            EngineeringWorkflowMode::SimpleTask,
        );
        assert!(
            clean_issues.is_empty(),
            "expected clean write_file rust code, got: {clean_issues:?}"
        );

        // TypeScript <write_file> catches `: any` and `as any` even when mode is Casual
        let bad_ts_write = r#"<write_file path="src/helper.tsx">
export function parsePayload(data: any): string {
    return (data as any).name;
}
</write_file>"#;
        let ts_issues = audit_generated_code_in_reply(
            "Создай файл src/helper.tsx",
            bad_ts_write,
            EngineeringWorkflowMode::Casual,
        );
        assert_eq!(ts_issues.len(), 1, "got: {ts_issues:?}");
        assert!(ts_issues[0].contains("any"));
    }

    #[test]
    fn test_deep_discovery_and_expert_decision_mode_triggers_and_directives() {
        // 1. Uncertainty / delegation detection
        for unsure in [
            "Не знаю, предложи сам",
            "Я не уверен, как лучше",
            "Не уверена, на твоё усмотрение",
            "На твое усмотрение",
            "Выбери сам оптимальный вариант",
            "Выбирай сам",
            "Решай сам",
            "Как считаешь нужным",
            "Сделай как лучше",
            "Сам выбери стек",
            "Посоветуй лучший подход",
            "Я пока не определился",
        ] {
            assert!(
                is_user_unsure_or_delegating_decision(unsure),
                "expected unsure/delegation for: {unsure}"
            );
        }
        assert!(!is_user_unsure_or_delegating_decision(
            "React + TypeScript + PostgreSQL"
        ));

        // 2. Skip-discovery detection
        for skip in [
            "Создай приложение, делай сразу",
            "Сразу создай калькулятор",
            "Спроектируй модуль без вопросов",
            "Не спрашивай, пиши код",
            "Пропусти вопросы и сделай скилл",
            "Сразу запиши файл",
        ] {
            assert!(
                has_explicit_skip_discovery_intent(skip),
                "expected skip discovery for: {skip}"
            );
        }
        assert!(!has_explicit_skip_discovery_intent(
            "Создай приложение для заметок"
        ));

        // 3. Turn 1 complex/under-specified creation prompts trigger Deep Discovery (including adjectives!)
        for complex in [
            ("Создай скилл для проверки гипотез, назови kaka.md", true),
            (
                "Создай скилл для расчёта кафеля в ванной, назови kafel.md",
                true,
            ),
            ("Создай инженерный калькулятор на Rust", false),
            ("Создай телеграм бота для трекера", false),
            ("Сделай мобильную игру про космос", false),
            ("Спроектируй систему уведомлений", false),
            ("Создай приложение для заметок", false),
            ("Сделай калькулятор", false),
            ("Создай систему авторизации", false),
            ("Создай модуль кэширования", false),
        ] {
            assert!(
                should_trigger_deep_discovery(complex.0, &[], complex.1),
                "expected Deep Discovery on Turn 1 for: {}",
                complex.0
            );
        }

        // 4. Deterministic/simple/detailed/skip/delegated prompts do NOT trigger Deep Discovery
        let detailed_tz = "Создай приложение: ".to_string() + &"требование ".repeat(35);
        assert!(detailed_tz.chars().count() >= 320);
        for non_discovery in [
            ("Удали старый файл kaka.md", false),
            ("Переименуй README.md в Stack.md", false),
            ("Какая погода в Новосибирске?", false),
            ("Погугли новости Rust", false),
            ("Привет, бро!", false),
            ("Создай файл test.txt с текстом Привет", false),
            ("Создай файл hello.py с print('hello')", false),
            ("Сделай работу с логами проще", false),
            ("Сделай миграцию схемы", false),
            ("Создай инженерный калькулятор на Rust, делай сразу", false),
            (
                "Создай приложение с кодом:\n```rust\nfn main() {}\n```",
                false,
            ),
            (detailed_tz.as_str(), false),
            ("Создай приложение для заметок, делай сразу", false),
            ("Не знаю, выбери сам", false),
        ] {
            assert!(
                !should_trigger_deep_discovery(non_discovery.0, &[], non_discovery.1),
                "must NOT trigger Deep Discovery for: {}",
                non_discovery.0
            );
        }

        // 5. Turn 2 after assistant asked discovery questions NEVER re-triggers Deep Discovery
        let discovery_history = vec![
            ChatHistoryMessage {
                role: "user".to_string(),
                content: "Создай приложение для заметок".to_string(),
            },
            ChatHistoryMessage {
                role: "assistant".to_string(),
                content: "Уточню 3 момента: 1. Платформа (web/mobile)? 2. Хранилище (SQLite/localStorage)?".to_string(),
            },
        ];
        assert!(has_prior_discovery_round(&discovery_history));
        assert!(!should_trigger_deep_discovery(
            "Создай приложение для заметок на React",
            &discovery_history,
            false
        ));

        // Weather history ending with a single feedback question '?' is NOT a discovery round (BLOCKER-2)
        let weather_history = vec![
            ChatHistoryMessage {
                role: "user".to_string(),
                content: "Какая сегодня погода в Новосибирске?".to_string(),
            },
            ChatHistoryMessage {
                role: "assistant".to_string(),
                content: "В Новосибирске сегодня -12°C, облачно. Нужен прогноз на завтра?"
                    .to_string(),
            },
        ];
        assert!(!has_prior_discovery_round(&weather_history));
        assert!(should_trigger_deep_discovery(
            "Создай инженерный калькулятор на Rust",
            &weather_history,
            false
        ));

        // Tiny greeting turn in history does NOT count as a prior discovery round
        let greeting_history = vec![
            ChatHistoryMessage {
                role: "user".to_string(),
                content: "Привет!".to_string(),
            },
            ChatHistoryMessage {
                role: "assistant".to_string(),
                content: "Привет! Как дела?".to_string(),
            },
        ];
        assert!(!has_prior_discovery_round(&greeting_history));
        assert!(should_trigger_deep_discovery(
            "Создай приложение для заметок",
            &greeting_history,
            false
        ));

        // 6. Directives contain all mandatory instructions
        let dd_dir = build_deep_discovery_directive(Some("kaka.md"));
        assert!(dd_dir.contains("kaka.md"));
        assert!(dd_dir.contains("<write_file>"));
        assert!(dd_dir.contains("3–5 конкретных"));
        assert!(dd_dir.contains("не знаю"));
        assert!(dd_dir.contains("на твоё усмотрение"));

        let ed_dir = build_expert_decision_directive();
        assert!(ed_dir.contains("EXPERT DECISION MODE"));
        assert!(ed_dir.contains("First Principles"));
        assert!(ed_dir.contains("обоснуй"));
        assert!(ed_dir.contains("БЕЗ повторных вопросов"));
        assert!(ed_dir.contains("<write_file path=\"...\">"));
        assert!(ed_dir.contains("Теперь создаю файл:"));
    }

    #[test]
    fn test_audit_with_options_skips_docs_in_mutation_mode_and_catches_9b_rust_bugs() {
        // 1. Clean Rust fenced block WITHOUT `### 3. Docs` passes when allow_file_mutations == true
        let clean_fenced = "```rust\npub fn round_to(v: f64, digits: u32) -> f64 {\n    let f = 10_f64.powi(digits as i32);\n    (v * f).round() / f\n}\n```";
        assert!(audit_generated_code_in_reply_with_options(
            "Сделай калькулятор на Rust",
            clean_fenced,
            EngineeringWorkflowMode::SimpleTask,
            true,
        )
        .is_empty());
        // With allow_file_mutations == false, missing Docs is still reported
        let docs_issues = audit_generated_code_in_reply_with_options(
            "Сделай калькулятор на Rust",
            clean_fenced,
            EngineeringWorkflowMode::SimpleTask,
            false,
        );
        assert!(docs_issues.iter().any(|i| i.contains("Docs")));

        // 2. Catches `.get().checked_add(` and `1_f64.powi(` / `1.0_f64.powi(`
        let buggy_calc = r#"<write_file path="src/lib.rs">
pub struct SafeF64(f64);
impl SafeF64 {
    pub fn get(&self) -> f64 { self.0 }
    pub fn add(self, other: Self) -> Option<f64> {
        self.get().checked_add(other.get())
    }
    pub fn round_digits(self, d: u32) -> f64 {
        let factor = 1_f64.powi(d as i32);
        (self.0 * factor).round() / factor
    }
}
</write_file>"#;
        let issues = audit_generated_code_in_reply_with_options(
            "Создай Rust-калькулятор",
            buggy_calc,
            EngineeringWorkflowMode::SimpleTask,
            true,
        );
        assert_eq!(issues.len(), 2, "expected 2 bugs, got: {issues:?}");
        assert!(issues.iter().any(|i| i.contains("checked_add")));
        assert!(issues.iter().any(|i| i.contains("1_f64.powi")));

        // 3. `10_f64.powi(` and `f64::checked_mul(` checks behave accurately
        assert!(!has_rust_one_pow_rounding_typo("let f = 10_f64.powi(2);"));
        assert!(!has_rust_one_pow_rounding_typo("let f = 11_f64.powi(2);"));
        assert!(has_rust_one_pow_rounding_typo("let f = 1.0_f64.powi(2);"));
        assert!(has_rust_float_checked_arith("f64::checked_mul(a, b)"));
        assert!(!has_rust_float_checked_arith(
            "let x: i64 = balance.checked_sub(amount)?;"
        ));

        // 4. `build_compiler_error_fix_prompt` safely truncates multi-byte UTF-8 compiler output to 2800 chars
        let long_cyrillic_err = "ошибка компиляции: ".repeat(200);
        let prompt = build_compiler_error_fix_prompt(&long_cyrillic_err);
        assert!(prompt.contains("усечён до 2800 символов"));
        assert!(prompt.contains("многострочный"));
        assert!(prompt.contains("help:"));
        let short_prompt = build_compiler_error_fix_prompt("error[E0308]: mismatched types");
        assert!(!short_prompt.contains("усечён"));
        assert!(prompt.contains("<write_file path=\"...\">"));
        assert!(prompt.contains("10_f64.powi(digits as i32)"));
        assert!(prompt.contains("unclosed delimiter"));
        assert!(prompt.contains("can't find bin"));
    }

    #[test]
    fn test_audit_detects_unclosed_write_unbalanced_braces_method_loop_and_phantom_bin() {
        // 1a. Unclosed <write_file> + truncated mid-expression caught
        let truncated_reply = r#"<write_file path="src/lib.rs">
pub fn add(a: f64, b: f64) -> f64 {
    let result = a + b;
    if !result.is_f"#;
        let trunc_issues = audit_generated_code_in_reply_with_options(
            "Создай библиотеку",
            truncated_reply,
            EngineeringWorkflowMode::SimpleTask,
            true,
        );
        assert!(
            trunc_issues.iter().any(|i| i.contains("обрыв файла")),
            "expected truncation issue, got: {trunc_issues:?}"
        );

        // 1b. Closed <write_file> with balanced braces, raw strings (r#""#, br##""##), literal `{}` / `'{'` / lifetimes,
        // and prose mentioning `<write_file>` passes with 0 false positives
        let clean_literals = concat!(
            "<write_file path=\"src/lib.rs\">\n",
            "// комментарий с незакрытой { скобкой\n",
            "/* блочный комментарий { тоже пропускается */\n",
            "pub fn fmt_brace<'a>(label: &'a str) -> String {\n",
            "    let ch = '{';\n",
            "    let esc = '\\'';\n",
            "    let s1 = r#\"{\"#;\n",
            "    let s2 = r#\"a \"{\" b\"#;\n",
            "    let p = r#\"C:\\temp\\\"#;\n",
            "    let b = br##\"{\"##;\n",
            "    let s3 = \"}\";\n",
            "    format!(\"{} {ch} {esc} {s1} {s2} {p} {:?} {s3}\", label, b)\n",
            "}\n",
            "</write_file>\n",
            "Записал через `<write_file>`."
        );
        assert!(audit_generated_code_in_reply_with_options(
            "Создай библиотеку",
            clean_literals,
            EngineeringWorkflowMode::SimpleTask,
            true,
        )
        .is_empty());
        assert!(!has_unbalanced_curly_braces(
            r##"let s = r#"{"#; let s2 = r#"a "{" b"#; let p = r#"C:\temp\"#; fn ok() { let s = "}"; }"##,
            CodeBlockLang::Rust
        ));

        // 2a. Combinatorial method loop: repeating segments + >= 8 shared 10-char prefix
        let looped_segment_reply = r#"<write_file path="src/lib.rs">
pub fn checked_powf_neg_frac_neg_frac(a: f64, b: f64) -> f64 { a + b }
</write_file>"#;
        let loop_issues_1 = audit_generated_code_in_reply_with_options(
            "Создай библиотеку",
            looped_segment_reply,
            EngineeringWorkflowMode::SimpleTask,
            true,
        );
        assert!(
            loop_issues_1
                .iter()
                .any(|i| i.contains("комбинаторное зацикливание")),
            "expected repeating segment loop issue, got: {loop_issues_1:?}"
        );

        let looped_prefix_reply = r#"<write_file path="src/lib.rs">
pub fn checked_powf_a() {}
pub fn checked_powf_b() {}
pub fn checked_powf_c() {}
pub fn checked_powf_d() {}
pub fn checked_powf_e() {}
pub fn checked_powf_f() {}
pub fn checked_powf_g() {}
pub fn checked_powf_h() {}
</write_file>"#;
        let loop_issues_2 = audit_generated_code_in_reply_with_options(
            "Создай библиотеку",
            looped_prefix_reply,
            EngineeringWorkflowMode::SimpleTask,
            true,
        );
        assert!(
            loop_issues_2
                .iter()
                .any(|i| i.contains("комбинаторное зацикливание")),
            "expected shared-prefix loop issue, got: {loop_issues_2:?}"
        );

        // 2b. Negative test: normal SafeF64 with 10 distinct methods produces 0 false positives
        let clean_safef64 = r#"<write_file path="src/lib.rs">
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SafeF64(f64);
impl SafeF64 {
    pub fn new(v: f64) -> Result<Self, &'static str> { if v.is_finite() { Ok(Self(v)) } else { Err("bad") } }
    pub fn value(self) -> f64 { self.0 }
    pub fn add(self, o: Self) -> Result<Self, &'static str> { Self::new(self.0 + o.0) }
    pub fn sub(self, o: Self) -> Result<Self, &'static str> { Self::new(self.0 - o.0) }
    pub fn mul(self, o: Self) -> Result<Self, &'static str> { Self::new(self.0 * o.0) }
    pub fn div(self, o: Self) -> Result<Self, &'static str> { if o.0 == 0.0 { Err("zero") } else { Self::new(self.0 / o.0) } }
    pub fn round_digits(self, d: u32) -> Result<Self, &'static str> { let f = 10_f64.powi(d as i32); Self::new((self.0 * f).round() / f) }
    pub fn abs(self) -> Self { Self(self.0.abs()) }
    pub fn push_history(h: &mut Vec<f64>, v: f64) { h.push(v); }
    pub fn clear_history(h: &mut Vec<f64>) { h.clear(); }
}
</write_file>"#;
        assert!(audit_generated_code_in_reply_with_options(
            "Создай калькулятор",
            clean_safef64,
            EngineeringWorkflowMode::SimpleTask,
            true,
        )
        .is_empty());

        // 3a. Phantom [[bin]] path = "src/main.rs" in Cargo.toml without src/main.rs
        let phantom_bin_reply = r#"<write_file path="Cargo.toml">
[package]
name = "calc"
version = "0.1.0"
edition = "2021"

[[bin]]
name = "calc"
path = "src/main.rs"
</write_file>
<write_file path="src/lib.rs">
pub fn add(a: f64, b: f64) -> f64 { a + b }
</write_file>"#;
        let bin_issues = audit_generated_code_in_reply_with_options(
            "Создай библиотеку",
            phantom_bin_reply,
            EngineeringWorkflowMode::SimpleTask,
            true,
        );
        assert!(
            bin_issues
                .iter()
                .any(|i| i.contains("[[bin]]") && i.contains("src/main.rs")),
            "expected phantom bin issue, got: {bin_issues:?}"
        );

        // 3b. Negative test: valid [[bin]] when src/main.rs IS written (and pure lib without [[bin]])
        let valid_bin_reply = format!(
            "{phantom_bin_reply}\n<write_file path=\"src/main.rs\">\nfn main() {{}}\n</write_file>"
        );
        assert!(audit_generated_code_in_reply_with_options(
            "Создай бинарник",
            &valid_bin_reply,
            EngineeringWorkflowMode::SimpleTask,
            true,
        )
        .is_empty());

        // 3c. Phantom [[example]] path = "examples/demo.rs" and stray `)` delimiter are caught
        let phantom_example_reply = r#"<write_file path="Cargo.toml">
[package]
name = "calc"
version = "0.1.0"
edition = "2021"

[[example]]
name = "demo"
path = "examples/demo.rs"
</write_file>
<write_file path="src/lib.rs">
pub fn sub(a: f64, b: f64) -> f64 {
    if !(a - b).is_finite()) { 0.0 } else { a - b }
}
</write_file>"#;
        let ex_issues = audit_generated_code_in_reply_with_options(
            "Создай библиотеку",
            phantom_example_reply,
            EngineeringWorkflowMode::SimpleTask,
            true,
        );
        assert!(ex_issues.iter().any(|i| i.contains("examples/demo.rs")));
        assert!(ex_issues.iter().any(|i| i.contains("обрыв файла")));

        // 3d. Invalid `[[lib]]` table-array syntax in Cargo.toml is caught
        let bad_lib_toml = "<write_file path=\"Cargo.toml\">\n[package]\nname = \"c\"\nversion = \"0.1.0\"\nedition = \"2021\"\n[[lib]]\n</write_file>\n<write_file path=\"src/lib.rs\">\npub fn ok() {}\n</write_file>";
        let bad_lib_issues = audit_generated_code_in_reply_with_options(
            "Создай библиотеку",
            bad_lib_toml,
            EngineeringWorkflowMode::SimpleTask,
            true,
        );
        assert!(bad_lib_issues.iter().any(|i| i.contains("[[lib]]")));
    }

    #[test]
    fn test_sanitize_assistant_reply_for_fix_turn_compacts_broken_file_and_keeps_small_cargo() {
        let cargo = "<write_file path=\"Cargo.toml\">\n[package]\nname = \"calc\"\nversion = \"0.1.0\"\nedition = \"2021\"\n</write_file>";
        let huge_cyrillic_body = format!(
            "// Комментарий на русском языке про вычисления\n{}",
            "pub fn checked_powf_neg_frac_neg_frac(x: f64) -> f64 { x }\n".repeat(120)
        );
        let broken_reply = format!(
            "<think>длинные размышления</think>\n{cargo}\n<write_file path=\"src/lib.rs\">\n{huge_cyrillic_body}"
        );

        let sanitized = sanitize_assistant_reply_for_fix_turn(&broken_reply);
        assert!(!sanitized.contains("длинные размышления"));
        assert!(sanitized.contains("[package]\nname = \"calc\""));
        assert!(sanitized.contains("файл усечён из-за обрыва/зацикливания"));
        assert!(sanitized.contains("</write_file>"));
        assert!(
            sanitized.len() < 2000,
            "sanitized too long: {}",
            sanitized.len()
        );

        // Small valid reply stays completely unchanged
        let clean_small = format!(
            "{cargo}\n<write_file path=\"src/lib.rs\">\npub fn ok() -> i32 {{ 1 }}\n</write_file>"
        );
        assert_eq!(
            sanitize_assistant_reply_for_fix_turn(&clean_small),
            clean_small
        );
    }

    fn healthy_multiline_lib(target_chars: usize) -> String {
        let mut body =
            String::from("#[derive(Debug, Clone, Copy, PartialEq)]\npub struct SafeF64(f64);\n");
        let mut idx = 0usize;
        while body.chars().count() < target_chars {
            body.push_str(&format!(
                "/// Операция номер {idx}\npub fn op_{idx}(a: f64, b: f64) -> f64 {{\n    let r = a * {idx}.0 + b;\n    r\n}}\n"
            ));
            idx += 1;
        }
        body
    }

    #[test]
    fn test_sanitize_keeps_healthy_2500_char_file_verbatim() {
        let lib = healthy_multiline_lib(2500);
        assert!(lib.chars().count() >= 2500);
        assert!(!is_write_file_structurally_broken("src/lib.rs", &lib));
        let reply = format!(
            "<write_file path=\"Cargo.toml\">\n[package]\nname = \"calc\"\n</write_file>\n<write_file path=\"src/lib.rs\">\n{lib}</write_file>\nГотово."
        );
        assert_eq!(sanitize_assistant_reply_for_fix_turn(&reply), reply);
    }

    #[test]
    fn test_single_line_repetition_runaway_detected_and_compacted() {
        let unit = "} else { let abs = x.abs(); if abs > 1e308 { Err(Error::Overflow) } else if !x.is_finite() { Ok(Self{x}) ";
        let runaway_line = format!(
            "pub fn new(x: f64) -> Result<Self, Error> {{ {}",
            unit.repeat(12)
        );
        assert!(runaway_line.chars().count() > 600);
        assert!(has_single_line_repetition_runaway(&runaway_line));
        assert!(is_write_file_structurally_broken(
            "src/lib.rs",
            &runaway_line
        ));

        // Long but non-repeating single line (e.g. a data table) is NOT a runaway
        let distinct_line: String = (0..200).map(|i| format!("{i},")).collect();
        assert!(distinct_line.chars().count() > 600);
        assert!(!has_single_line_repetition_runaway(&distinct_line));
        // Cyrillic long line does not panic on char windows
        let cyr = "привет мир ".repeat(80);
        assert!(has_single_line_repetition_runaway(&cyr));

        let reply = format!("<write_file path=\"src/lib.rs\">\n{runaway_line}\n</write_file>");
        let issues = audit_generated_code_in_reply_with_options(
            "Создай библиотеку",
            &reply,
            EngineeringWorkflowMode::SimpleTask,
            true,
        );
        assert!(issues
            .iter()
            .any(|i| i.contains("комбинаторное зацикливание")));
        let sanitized = sanitize_assistant_reply_for_fix_turn(&reply);
        assert!(sanitized.contains("файл усечён из-за обрыва/зацикливания"));
        assert!(sanitized.chars().count() < reply.chars().count());
        assert!(reply_has_broken_write_file(&reply));
        assert!(reply_has_broken_write_file(
            "<write_file path=\"src/lib.rs\">\npub fn a() {"
        ));
        assert!(!reply_has_broken_write_file(
            "<write_file path=\"src/lib.rs\">\npub fn a() -> i32 {\n    1\n}\n</write_file>"
        ));
    }
}
