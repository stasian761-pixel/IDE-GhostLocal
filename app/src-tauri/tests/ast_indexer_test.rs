use localghost_core::commands::episodic::calculate_utility_score;
use localghost_core::commands::indexer::{
    chunk_source_code, compute_embedding_768, cosine_similarity,
    detect_language, is_ignored_path,
};
use localghost_core::commands::palette::extract_symbols_from_content;
use localghost_core::commands::quick_open::fuzzy_match;
use localghost_core::commands::rag_inspector::detect_rule_pair_conflict;

#[test]
fn test_detect_language_and_ignore_rules() {
    assert_eq!(detect_language("src/index.ts"), "typescript");
    assert_eq!(detect_language("src/App.tsx"), "typescript");
    assert_eq!(detect_language("src/main.rs"), "rust");
    assert_eq!(detect_language("scripts/eval.py"), "python");
    assert_eq!(detect_language("README.md"), "markdown");

    // Ignored paths
    assert!(is_ignored_path("node_modules/react/index.js"));
    assert!(is_ignored_path("target/debug/localghost.exe"));
    assert!(is_ignored_path(".git/HEAD"));
    assert!(is_ignored_path(".env"));
    assert!(is_ignored_path(".env.local"));
    assert!(is_ignored_path("certs/private.pem"));
    assert!(is_ignored_path(".localghost/project.db"));

    // Eligible paths
    assert!(!is_ignored_path("src/services/billing.ts"));
    assert!(!is_ignored_path("src-tauri/src/main.rs"));
}

#[test]
fn test_ast_chunk_source_code_semantic_boundaries() {
    let ts_code = r#"
export interface UserProfile {
    id: string;
    username: string;
}

export function calculateMargin(price: number, cost: number): number {
    const margin = price - cost;
    return margin;
}

export const fetchOrders = async () => {
    return [];
};
"#;

    let chunks = chunk_source_code("file-1", "src/services/order.ts", ts_code);
    assert!(!chunks.is_empty());

    // Should detect interface and functions as separate chunks
    let symbols: Vec<String> = chunks
        .iter()
        .filter_map(|c| c.identifier_name.clone())
        .collect();

    assert!(symbols.iter().any(|s| s.contains("UserProfile")));
    assert!(symbols.iter().any(|s| s.contains("calculateMargin")));

    for c in &chunks {
        assert!(c.token_count > 0);
        assert!(c.start_line <= c.end_line);
    }
}

#[test]
fn test_768d_embedding_and_cosine_similarity() {
    let text_a = "Zustand state store for managing authentication tokens";
    let text_b = "Zustand store authentication tokens user session";
    let text_c = "PostgreSQL docker container configuration and backup";

    let emb_a = compute_embedding_768(text_a);
    let emb_b = compute_embedding_768(text_b);
    let emb_c = compute_embedding_768(text_c);

    assert_eq!(emb_a.len(), 768);
    assert_eq!(emb_b.len(), 768);
    assert_eq!(emb_c.len(), 768);

    // L2 norm must be approximately 1.0 (unit vector)
    let norm_a: f32 = emb_a.iter().map(|x| x * x).sum::<f32>().sqrt();
    assert!((norm_a - 1.0).abs() < 1e-3);

    // Self similarity must be 1.0
    let self_sim = cosine_similarity(&emb_a, &emb_a);
    assert!((self_sim - 1.0).abs() < 1e-4);

    // Similar text should have higher similarity than unrelated text
    let sim_ab = cosine_similarity(&emb_a, &emb_b);
    let sim_ac = cosine_similarity(&emb_a, &emb_c);

    assert!(
        sim_ab > sim_ac,
        "Expected sim_ab ({sim_ab}) > sim_ac ({sim_ac})"
    );
}

#[test]
fn test_detect_rule_pair_conflict() {
    let conflict = detect_rule_pair_conflict(
        "rule-1",
        "Всегда использовать Zustand для стейта",
        "Запрещено использовать useState для глобального состояния, только create_store",
        "**/*",
        "rule-2",
        "Использовать локальный useState",
        "Для всех экранов использовать useState и useReducer",
        "**/*",
    );

    assert!(conflict.is_some());
    let c = conflict.unwrap();
    assert_eq!(c.conflict_type, "contradiction");
    assert!(c.description.contains("состоянием"));

    // Non-conflicting rules
    let no_conflict = detect_rule_pair_conflict(
        "rule-1",
        "Strict TypeScript",
        "Запрет any",
        "src/**/*",
        "rule-3",
        "Logging format",
        "Писать логи в json",
        "src/**/*",
    );
    assert!(no_conflict.is_none());
}

#[test]
fn test_nucleo_fuzzy_match_ranking() {
    let candidate = "src/controllers/userBillingController.ts";
    let res = fuzzy_match("userbill", candidate);

    assert!(res.is_some());
    let (score, indices) = res.unwrap();
    assert!(score > 50);
    assert!(!indices.is_empty());

    // Non matching pattern
    assert!(fuzzy_match("xyz999", candidate).is_none());
}

#[test]
fn test_episodic_utility_score_calculation() {
    // Zero applied, zero rollback: (0 - 0) / (0 + 0 + 1) = 0.0
    assert_eq!(calculate_utility_score(0, 0), 0.0);

    // 10 applied, 0 rollback: (10 - 0) / (10 + 0 + 1) = 10 / 11 ~ 0.909
    let high = calculate_utility_score(10, 0);
    assert!(high > 0.9);

    // 2 applied, 5 rollback: (2 - 10) / (2 + 5 + 1) = -8 / 8 = -1.0
    let low = calculate_utility_score(2, 5);
    assert_eq!(low, -1.0);
}

#[test]
fn test_extract_symbols_from_content() {
    let code = r#"
pub struct OrderService {
    db: rusqlite::Connection,
}

pub async fn execute_order(order_id: &str) -> Result<(), String> {
    Ok(())
}
"#;

    let symbols = extract_symbols_from_content(code, "src/order.rs");
    assert_eq!(symbols.len(), 2);
    assert_eq!(symbols[0].name, "OrderService");
    assert_eq!(symbols[0].kind, "class");
    assert_eq!(symbols[1].name, "execute_order");
    assert_eq!(symbols[1].kind, "function");
}
