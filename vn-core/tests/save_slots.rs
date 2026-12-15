use vn_core::theme::{validate, Theme, Thumbnail};
use vn_core::validate::{AssetIndex, IssueKind, Severity};

fn paged(columns: u32, rows: u32, pages: u32, thumbnail: Thumbnail) -> Theme {
    let mut theme = Theme::default();
    theme.save_slots.thumbnail = thumbnail;
    theme.save_slots.columns = columns;
    theme.save_slots.rows = rows;
    theme.save_slots.pages.enabled = true;
    theme.save_slots.pages.manual_pages = pages;
    theme
}

#[test]
fn thumbnail_limits_follow_the_manual_slot_caps_and_quota_warns() {
    let assets = AssetIndex::new();
    let save_issues = |theme: &Theme| {
        validate(theme, &assets)
            .into_iter()
            .filter(|i| i.field.starts_with("save_slots"))
            .collect::<Vec<_>>()
    };

    // small/off: up to 60 manual slots (2×3×10) is valid, estimate < 4 MB.
    let small_60 = paged(2, 3, 10, Thumbnail::Small);
    assert!(
        save_issues(&small_60).is_empty(),
        "{:?}",
        save_issues(&small_60)
    );
    // 61+ manual slots is an error (3×6×10 = 180).
    let small_180 = paged(3, 6, 10, Thumbnail::Small);
    let issues = save_issues(&small_180);
    assert!(
        issues.iter().any(|i| {
            i.field == "save_slots.pages.manual_pages"
                && i.severity == Severity::Error
                && i.message.contains("at most 60")
        }),
        "{issues:?}"
    );
    // Estimated web storage above 4 MB emits a warning (defensive).
    assert!(
        issues.iter().any(|i| {
            i.field == "save_slots.thumbnail"
                && i.severity == Severity::Warning
                && i.message.contains("4 MB")
        }),
        "{issues:?}"
    );

    // large thumbnails: at most 16 manual slots (2×2×4 = 16 ok, 2×3×3 = 18 error).
    let large_16 = paged(2, 2, 4, Thumbnail::Large);
    assert!(
        save_issues(&large_16).is_empty(),
        "{:?}",
        save_issues(&large_16)
    );
    let large_18 = paged(2, 3, 3, Thumbnail::Large);
    let issues = save_issues(&large_18);
    assert!(
        issues.iter().any(|i| {
            i.kind == IssueKind::ThemeValue
                && i.field == "save_slots.pages.manual_pages"
                && i.severity == Severity::Error
                && i.message.contains("at most 16")
        }),
        "{issues:?}"
    );
}
