use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

pub const VALID_THEME_IDS: &[&str] = &[
    "dark-default",
    "deep-graphite",
    "light-paper",
    "beige-gold-warm",
    "custom",
];

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct EditorSettings {
    #[schemars(range(min = 8, max = 48))]
    pub font_size: u32,
    pub font_family: String,
    pub font_ligatures: bool,
    #[schemars(range(min = 1.0, max = 2.5))]
    pub line_height: f32,
    #[schemars(range(min = 1, max = 8))]
    pub tab_size: u32,
    pub word_wrap: String,
    pub minimap_enabled: bool,
    pub cursor_blinking: String,
}

impl Default for EditorSettings {
    fn default() -> Self {
        Self {
            font_size: 14,
            font_family: "JetBrains Mono, Consolas, monospace".to_string(),
            font_ligatures: true,
            line_height: 1.5,
            tab_size: 2,
            word_wrap: "off".to_string(),
            minimap_enabled: true,
            cursor_blinking: "smooth".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct WallpaperSettings {
    pub enabled: bool,
    pub custom_image_path: Option<String>,
    #[schemars(range(min = 0.05, max = 0.50))]
    pub dimming_opacity: f32,
    #[schemars(range(min = 0, max = 20))]
    pub blur_radius_px: u32,
}

impl Default for WallpaperSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            custom_image_path: None,
            dimming_opacity: 0.20,
            blur_radius_px: 4,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CustomThemeColors {
    pub background_hex: String,
    pub text_hex: String,
    pub primary_button_hex: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct AppearanceSettings {
    pub theme_id: String,
    #[schemars(range(min = 0.85, max = 1.5))]
    pub ui_scale: f32,
    pub accent_color: String,
    pub custom_colors: Option<CustomThemeColors>,
    pub font_color_scale: Option<String>,
    pub compact_mode: bool,
    pub wallpaper: WallpaperSettings,
}

impl Default for AppearanceSettings {
    fn default() -> Self {
        Self {
            theme_id: "dark-default".to_string(),
            ui_scale: 1.0,
            accent_color: "#5BF0B8".to_string(),
            custom_colors: None,
            font_color_scale: None,
            compact_mode: false,
            wallpaper: WallpaperSettings::default(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct AiInferenceSettings {
    pub default_model_path: Option<String>,
    #[schemars(range(min = 0, max = 99))]
    pub gpu_ngl_layers: u32,
    #[schemars(range(min = 2048, max = 32768))]
    pub context_window_tokens: u32,
    #[schemars(range(min = 1, max = 64))]
    pub cpu_threads: u32,
    pub flash_attention: bool,
    #[schemars(range(min = 0.0, max = 2.0))]
    pub temperature: f32,
    #[schemars(range(min = 0.0, max = 1.0))]
    pub top_p: f32,
}

impl Default for AiInferenceSettings {
    fn default() -> Self {
        Self {
            default_model_path: None,
            gpu_ngl_layers: 28,
            context_window_tokens: 16384,
            cpu_threads: 10,
            flash_attention: true,
            temperature: 0.2,
            top_p: 0.9,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct AppConfigSchema {
    pub editor: EditorSettings,
    pub appearance: AppearanceSettings,
    pub ai: AiInferenceSettings,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EffectiveSettingsPayload {
    pub effective: AppConfigSchema,
    pub user_global: serde_json::Value,
    pub workspace: Option<serde_json::Value>,
    pub overridden_keys: Vec<String>,
    pub recovered_from_corruption: bool,
    pub corrupted_backup_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct KeybindingEntry {
    pub command_id: String,
    pub key: String,
    pub when: Option<String>,
    pub is_user_defined: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct KeybindingConflict {
    pub key: String,
    pub commands: Vec<String>,
    pub when_contexts: Vec<Option<String>>,
}
