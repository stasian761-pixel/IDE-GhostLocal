pub mod manager;
pub mod models;

#[cfg(test)]
mod tests;

pub use manager::{
    atomic_write_json, default_keybindings, detect_conflicts, generate_settings_json_schema,
    get_effective_settings, get_keybindings, get_system_monospace_fonts, merge_settings,
    reset_workspace_key, save_keybinding, save_scoped_settings,
};
pub use models::{
    AiInferenceSettings, AppConfigSchema, AppearanceSettings, CustomThemeColors, EditorSettings,
    EffectiveSettingsPayload, KeybindingConflict, KeybindingEntry, WallpaperSettings,
};
