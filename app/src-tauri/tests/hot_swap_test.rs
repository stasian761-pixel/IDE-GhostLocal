use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use localghost_core::inference::hot_swap::{
    HotSwapStage, ModelHotSwapDispatcher, RegisteredModel, SwapStepEvent,
};
use localghost_core::inference::sidecar::{LlamaServerConfig, LlamaSidecarSupervisor};
use localghost_core::storage::DatabaseManager;

fn create_temp_test_dir(test_name: &str) -> PathBuf {
    let base = std::env::temp_dir();
    let unique = format!(
        "localghost_hotswap_test_{}_{}",
        test_name,
        uuid::Uuid::new_v4()
    );
    let path = base.join(unique);
    std::fs::create_dir_all(&path).expect("Failed to create temp test directory");
    path
}

#[tokio::test]
async fn test_seed_default_models_and_list() {
    let temp_dir = create_temp_test_dir("seed");
    let db = Arc::new(DatabaseManager::init(temp_dir).expect("DB init failed"));
    let supervisor = Arc::new(
        LlamaSidecarSupervisor::new(LlamaServerConfig::default(), None)
            .expect("Supervisor init failed"),
    );

    let dispatcher = ModelHotSwapDispatcher::new(supervisor, db);

    let models = dispatcher.list_models().expect("Failed to list models");
    assert_eq!(
        models.len(),
        4,
        "Must seed exactly 4 default curated models"
    );

    let qwen7b = models.iter().find(|m| m.id == "qwen2.5-coder-7b").unwrap();
    assert_eq!(qwen7b.model_name, "Qwen 2.5 Coder 7B Instruct");
    assert_eq!(qwen7b.n_gpu_layers, 28);
    assert!(qwen7b.is_active);
    assert_eq!(
        qwen7b.memory_placement.as_deref(),
        Some("100% VRAM (28/28 слоев)")
    );
    assert_eq!(qwen7b.is_embedding_model, Some(false));

    let qwen14b = models.iter().find(|m| m.id == "qwen2.5-coder-14b").unwrap();
    assert_eq!(qwen14b.n_gpu_layers, 30);
    assert!(!qwen14b.is_active);
    assert_eq!(
        qwen14b.memory_placement.as_deref(),
        Some("Гибрид: 30 VRAM + 18 RAM")
    );

    let embed = models.iter().find(|m| m.id == "nomic-embed-text").unwrap();
    assert_eq!(embed.n_gpu_layers, 0);
    assert_eq!(embed.is_embedding_model, Some(true));
    assert_eq!(
        embed.memory_placement.as_deref(),
        Some("Системная RAM (CPU AVX2)")
    );
}

#[tokio::test]
async fn test_execute_hot_swap_transition_and_events() {
    let temp_dir = create_temp_test_dir("transition");
    let db = Arc::new(DatabaseManager::init(temp_dir).expect("DB init failed"));
    let supervisor = Arc::new(
        LlamaSidecarSupervisor::new(LlamaServerConfig::default(), None)
            .expect("Supervisor init failed"),
    );

    let dispatcher = ModelHotSwapDispatcher::new(supervisor, db);

    // Initial state: 7b is active
    let initial_models = dispatcher.list_models().unwrap();
    let initial_active = initial_models.iter().find(|m| m.is_active).unwrap();
    assert_eq!(initial_active.id, "qwen2.5-coder-7b");

    // Perform hot-swap to 14B model
    let events = Arc::new(Mutex::new(Vec::<SwapStepEvent>::new()));
    let events_clone = events.clone();

    let duration_ms = dispatcher
        .execute_hot_swap("qwen2.5-coder-14b", move |ev| {
            events_clone.lock().unwrap().push(ev);
        })
        .await
        .expect("Hot-swap execution failed");

    assert!(duration_ms > 0, "Hot swap must measure elapsed duration");

    let recorded = events.lock().unwrap().clone();
    assert_eq!(recorded.len(), 4, "Must emit 4 consecutive step events");
    assert_eq!(recorded[0].step, 1);
    assert_eq!(recorded[0].percent, 25);
    assert_eq!(recorded[0].stage, HotSwapStage::TerminatingPrevious);

    assert_eq!(recorded[1].step, 2);
    assert_eq!(recorded[1].percent, 50);
    assert_eq!(recorded[1].stage, HotSwapStage::VerifyingVramClean);

    assert_eq!(recorded[2].step, 3);
    assert_eq!(recorded[2].percent, 75);
    assert_eq!(recorded[2].stage, HotSwapStage::SpawningNewModel);

    assert_eq!(recorded[3].step, 4);
    assert_eq!(recorded[3].percent, 100);
    assert_eq!(recorded[3].stage, HotSwapStage::HealthCheckReady);

    // Check updated SQLite state
    let updated_models = dispatcher.list_models().unwrap();
    let new_active = updated_models.iter().find(|m| m.is_active).unwrap();
    assert_eq!(
        new_active.id, "qwen2.5-coder-14b",
        "New active model must be 14B"
    );

    let old_7b = updated_models
        .iter()
        .find(|m| m.id == "qwen2.5-coder-7b")
        .unwrap();
    assert!(!old_7b.is_active, "Old model must now be inactive");
}

#[tokio::test]
async fn test_unload_active_model() {
    let temp_dir = create_temp_test_dir("unload");
    let db = Arc::new(DatabaseManager::init(temp_dir).expect("DB init failed"));
    let supervisor = Arc::new(
        LlamaSidecarSupervisor::new(LlamaServerConfig::default(), None)
            .expect("Supervisor init failed"),
    );

    let dispatcher = ModelHotSwapDispatcher::new(supervisor, db);

    // Unload active model
    dispatcher
        .unload_active_model()
        .await
        .expect("Unload failed");

    let models = dispatcher.list_models().unwrap();
    assert!(
        models.iter().all(|m| !m.is_active),
        "No models should be active after unload"
    );

    let active_id = dispatcher.get_active_model_id().await;
    assert!(active_id.is_none());
}

#[tokio::test]
async fn test_register_and_delete_custom_model() {
    let temp_dir = create_temp_test_dir("custom");
    let db = Arc::new(DatabaseManager::init(temp_dir).expect("DB init failed"));
    let supervisor = Arc::new(
        LlamaSidecarSupervisor::new(LlamaServerConfig::default(), None)
            .expect("Supervisor init failed"),
    );

    let dispatcher = ModelHotSwapDispatcher::new(supervisor, db);

    let custom = RegisteredModel {
        id: "custom-deepseek-v2".to_string(),
        model_name: "DeepSeek Coder v2 Custom".to_string(),
        gguf_path: "models/deepseek-v2.gguf".to_string(),
        parameter_size: "16B".to_string(),
        quantization: "Q4_K_M".to_string(),
        context_length: 32768,
        n_gpu_layers: 24,
        is_active: false,
        created_at: "2026-11-21".to_string(),
        updated_at: "2026-11-21".to_string(),
        file_size_mb: None,
        memory_placement: None,
        is_embedding_model: None,
    };

    dispatcher.register_model(&custom).expect("Register failed");

    let models = dispatcher.list_models().unwrap();
    assert!(models.iter().any(|m| m.id == "custom-deepseek-v2"));

    // Attempting to delete active model fails
    let err = dispatcher.delete_model("qwen2.5-coder-7b");
    assert!(err.is_err(), "Must prevent deleting active model");

    // Deleting inactive custom model succeeds
    dispatcher
        .delete_model("custom-deepseek-v2")
        .expect("Delete failed");
    let after_delete = dispatcher.list_models().unwrap();
    assert!(!after_delete.iter().any(|m| m.id == "custom-deepseek-v2"));
}
