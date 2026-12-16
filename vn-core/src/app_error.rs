//! Structured application errors for non-validation surfaces (export, preview,
//! player-facing failures). Text lives in the editor catalog; these records
//! carry stable codes, structured parameters and optional where-to-fix targets.
//! Raw backend prose and checked paths stay in `raw` (details fold only).

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

use crate::issues::{FixTarget, FixTargetKind};

/// Stable application error codes (P4/P5 catalog coverage).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct AppErrorCodeSpec {
    pub code: &'static str,
    /// Primary target kind when fixed; `None` means the target is dynamic
    /// (for example `export.validation` points at the first error) or absent.
    pub target_kind: Option<FixTargetKind>,
}

pub const APP_ERROR_MANIFEST: &[AppErrorCodeSpec] = &[
    AppErrorCodeSpec {
        code: "format.missing_project",
        target_kind: Some(FixTargetKind::ProjectFolder),
    },
    AppErrorCodeSpec {
        code: "format.parse",
        target_kind: Some(FixTargetKind::ProjectFolder),
    },
    AppErrorCodeSpec {
        code: "format.unsupported_version",
        target_kind: Some(FixTargetKind::ProjectFolder),
    },
    AppErrorCodeSpec {
        code: "format.migration",
        target_kind: Some(FixTargetKind::ProjectFolder),
    },
    AppErrorCodeSpec {
        code: "export.validation",
        target_kind: None,
    },
    AppErrorCodeSpec {
        code: "export.outdated_template",
        target_kind: Some(FixTargetKind::ExportTarget),
    },
    AppErrorCodeSpec {
        code: "export.missing_templates",
        target_kind: Some(FixTargetKind::ExportTarget),
    },
    AppErrorCodeSpec {
        code: "export.write",
        target_kind: None,
    },
    AppErrorCodeSpec {
        code: "export.io",
        target_kind: None,
    },
    AppErrorCodeSpec {
        code: "preview.start",
        target_kind: Some(FixTargetKind::ProjectField),
    },
    AppErrorCodeSpec {
        code: "preview.template_missing",
        target_kind: Some(FixTargetKind::ExportTarget),
    },
    AppErrorCodeSpec {
        code: "io.open",
        target_kind: Some(FixTargetKind::ProjectFolder),
    },
    AppErrorCodeSpec {
        code: "io.save",
        target_kind: Some(FixTargetKind::ProjectFolder),
    },
    AppErrorCodeSpec {
        code: "asset.import.not_kind",
        target_kind: Some(FixTargetKind::Asset),
    },
    AppErrorCodeSpec {
        code: "asset.import.not_font_or_licence",
        target_kind: Some(FixTargetKind::Asset),
    },
    AppErrorCodeSpec {
        code: "recovery.too_large",
        target_kind: None,
    },
    AppErrorCodeSpec {
        code: "recovery.write_failed",
        target_kind: None,
    },
    AppErrorCodeSpec {
        code: "app.unknown",
        target_kind: None,
    },
];

/// Structured error shape accepted by `presentError` in the editor.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct AppError {
    pub code: String,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub params: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target: Option<FixTarget>,
    /// Raw backend/player prose (details fold only).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub raw: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    /// Legacy message fallback for older callers; not the localized UI text.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

impl AppError {
    pub fn new(code: impl Into<String>) -> Self {
        AppError {
            code: code.into(),
            ..Default::default()
        }
    }

    pub fn with_param(mut self, key: impl Into<String>, value: impl Into<String>) -> Self {
        self.params.insert(key.into(), value.into());
        self
    }

    pub fn with_target(mut self, target: FixTarget) -> Self {
        self.target = Some(target);
        self
    }

    pub fn with_raw(mut self, raw: impl Into<String>) -> Self {
        self.raw = Some(raw.into());
        self
    }

    pub fn with_path(mut self, path: impl Into<String>) -> Self {
        self.path = Some(path.into());
        self
    }

    pub fn with_message(mut self, message: impl Into<String>) -> Self {
        self.message = Some(message.into());
        self
    }
}

pub fn app_error_manifest() -> Vec<AppErrorCodeSpec> {
    APP_ERROR_MANIFEST.to_vec()
}

/// Convert a format error to a stable app error (used by export/preview).
pub fn format_app_error(error: &crate::error::FormatError) -> AppError {
    let raw = error.to_string();
    let code = match error {
        crate::error::FormatError::MissingProject => "format.missing_project",
        crate::error::FormatError::UnsupportedVersion { .. } => "format.unsupported_version",
        crate::error::FormatError::Migration { .. } => "format.migration",
        _ => "format.parse",
    };
    let mut app = AppError::new(code)
        .with_target(FixTarget::ProjectFolder)
        .with_raw(raw.clone())
        .with_message(raw.clone());
    if let crate::error::FormatError::Parse { path, .. }
    | crate::error::FormatError::Serialize { path, .. } = error
    {
        app = app.with_path(path.clone());
    }
    app
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_error_manifest_codes_are_unique_and_non_empty() {
        let mut seen = std::collections::BTreeSet::new();
        for entry in APP_ERROR_MANIFEST {
            assert!(!entry.code.is_empty());
            assert!(
                seen.insert(entry.code),
                "duplicate app error code {}",
                entry.code
            );
            assert!(
                entry.code.contains('.'),
                "app error codes use dot form: {}",
                entry.code
            );
        }
    }
}
