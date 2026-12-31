//! Generates the editor's real validator fixture. `UPDATE_FIXTURES=1 cargo test -p vn-core --test issues_fixture` rewrites it.

use std::collections::BTreeMap;
use std::path::PathBuf;

use vn_core::animation::AnimationSources;
use vn_core::animation::{
    animated_gif_hint, animation_collision, check_animation_ref, unreadable_frame_issue,
    validate_animation_with_dims,
};
use vn_core::issues::FixTarget;
use vn_core::theme::{OptionGroup, OptionsLayout, PlayerFontChoice, TabItem, Theme, Thumbnail};
use vn_core::{
    validate, validate_with_animations, AssetIndex, Issue, IssueKind, Project, Severity,
};

fn fixture_issues() -> Vec<Issue> {
    let mut files: BTreeMap<String, String> = BTreeMap::new();
    files.insert(
        "project.json".into(),
        r#"{"format_version":5,"title":"Test","game_id":"CON","start_scene":"start","variables":[
        {"id":"Bad","kind":"bool","default":false},
        {"id":"flag","kind":"bool","default":"oops"},
        {"id":"flag","kind":"int","default":1},
        {"id":"named_empty","kind":"bool","default":false,"name":"   "},
        {"id":"named_long","kind":"bool","default":false,"name":"1234567890123456789012345678901234567890123456789012345678901"},
        {"id":"named_one","kind":"bool","default":false,"name":"Trust"},
        {"id":"named_two","kind":"int","default":0,"name":" Trust "},
        {"id":"named_bad","kind":"bool","default":"oops","name":"  Trusted  "}
    ]}"#
        .to_string(),
    );
    files.insert(
        "characters/anna.json".into(),
        r#"{"id":"anna","display_name":"Anna","expressions":{
        "smile":"assets/images/missing.png","bad":"../bad.png"}}"#
            .to_string(),
    );
    files.insert("scenes/start.json".into(), r#"{"id":"start","title":"Утро","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"background","id":"s1","asset":"assets/images/bg.png"},
        {"type":"background","id":"s1","asset":"assets/images/gone.png"},
        {"type":"show","id":"s2","character":"bob","expression":"smile","position":"center"},
        {"type":"show","id":"s3","character":"anna","expression":"sad","position":"center"},
        {"type":"set","id":"s4","variable":"ghost","value":true},
        {"type":"jump","id":"s5","to":"nowhere"},
        {"type":"line","id":"s6","speaker":"anna","text":"Привет"},
        {"type":"choice","id":"s7","options":[]},
        {"type":"choice","id":"s8","options":[{"label":"only","condition":{"all":[{"variable":"flag","op":"eq","value":true}]},"then":"continue"}]},
        {"type":"jump","id":"s9","to":"start","when":{"all":[{"variable":"flag","op":"lt","value":1}]}},
        {"type":"camera","id":"cam1","zoom":9.0,"x":1.5},
        {"type":"camera","id":"cam2","zoom":4.0,"x":0.05},
        {"type":"camera_shake","id":"shake","strength":2.0,"duration_ms":0}
    ],"exit":{"type":"end"}}"#.to_string());
    files.insert(
        "scenes/loop.json".into(),
        r#"{"id":"loop","title":"Петля","graph_pos":{"x":1.0,"y":0.0},"steps":[
        {"type":"jump","id":"j","to":"loop"},
        {"type":"line","id":"never","text":"never"},
        {"type":"set","id":"badval","variable":"flag","value":1},
        {"type":"set","id":"novar","variable":"","value":true},
        {"type":"jump","id":"noscene","to":""}
    ],"exit":{"type":"end"}}"#
            .to_string(),
    );
    let project = Project::from_files(files).unwrap();
    let assets = AssetIndex::from_paths(["assets/images/bg.png"]);
    let mut issues = validate(&project, &assets);
    // A game font without letters: every text of the story has a warning.
    let no_letters = vn_core::letters::GameLetters {
        game: Some(Default::default()),
        ..Default::default()
    };
    let default_theme = vn_core::theme::Theme::default();
    let letters = vn_core::letters::check(&project, &default_theme, None, &no_letters, "");
    issues.extend(
        letters
            .issues
            .into_iter()
            .filter(|issue| !issue.field.starts_with("strings.")),
    );
    // Invalid ids cannot be loaded from files (from_files rejects them), so
    // construct them in memory for the remaining reason variants.
    let mut bad = project.clone();
    bad.meta.start_scene = "Bad Start".into();
    bad.characters.insert(
        "Bad".into(),
        vn_core::Character {
            id: "Bad".into(),
            display_name: "Bad".into(),
            name_color: None,
            expressions: Default::default(),
            talk: Default::default(),
        },
    );
    let mut bad_scene = bad.scenes.get("loop").unwrap().clone();
    bad_scene.id = "Bad Scene".into();
    bad.scenes.insert("Bad Scene".into(), bad_scene);
    for step in &mut bad.scenes.get_mut("start").unwrap().steps {
        if let vn_core::Step::Show { id, .. } = step {
            *id = "Bad Id".into();
            break;
        }
    }
    issues.extend(validate(&bad, &assets).into_iter().filter(|issue| {
        matches!(
            issue.kind,
            IssueKind::InvalidId | IssueKind::MissingStartScene
        )
    }));
    let theme = vn_core::theme::Theme::from_json(
        r##"{"dialogue":{"box":{"color":"red","image":"assets/images/missing.png"}},
        "title":{"background":"../bad.png"},
        "fonts":{"ui":{"path":"assets/fonts/missing.otf","license":"assets/fonts/nope.txt"}}}"##,
    )
    .unwrap();
    issues.extend(vn_core::theme::validate(&theme, &assets));
    issues.push(Issue {
        severity: Severity::Warning,
        kind: IssueKind::FontFallback,
        reason: Some("detail".into()),
        scene: None,
        step: None,
        field: "font".into(),
        message: "No font is available.".into(),
        params: [("field".to_string(), "font".to_string())].into(),
        target: FixTarget::theme_field("font"),
    });
    let mut faux_params = BTreeMap::new();
    faux_params.insert("field".to_string(), "fonts".to_string());
    faux_params.insert("value".to_string(), "assets/fonts/MyFont.otf".to_string());
    faux_params.insert("reason".to_string(), "faux".to_string());
    faux_params.insert("style".to_string(), "bold".to_string());
    issues.push(Issue {
        severity: Severity::Warning,
        kind: IssueKind::FontFallback,
        reason: Some("faux".into()),
        scene: None,
        step: None,
        field: "fonts".into(),
        message: "Custom font `assets/fonts/MyFont.otf` has no bold face; faux bold will be used."
            .into(),
        params: faux_params,
        target: FixTarget::theme_field("fonts"),
    });
    let mut builtin_params = BTreeMap::new();
    builtin_params.insert("field".to_string(), "fonts".to_string());
    builtin_params.insert("value".to_string(), "dialogue".to_string());
    builtin_params.insert("reason".to_string(), "faux_builtin".to_string());
    builtin_params.insert("style".to_string(), "italic".to_string());
    issues.push(Issue {
        severity: Severity::Warning,
        kind: IssueKind::FontFallback,
        reason: Some("faux_builtin".into()),
        scene: None,
        step: None,
        field: "fonts".into(),
        message: "Built-in dialogue font has no italic face; faux italic will be used.".into(),
        params: builtin_params,
        target: FixTarget::theme_field("fonts"),
    });
    issues.push(animated_gif_hint("assets/images/raw.gif", 12));
    issues.extend(validate_animation_with_dims(
        "assets/images/broken.anim.json",
        "{",
        None,
    ));
    issues.extend(validate_animation_with_dims(
        "assets/images/anim.anim.json",
        r#"{"animation_version":1,"source":{"kind":"file","path":"assets/images/other/a.webp"},"scale":0.1,"fps":0}"#,
        Some(&[(3000, 10), (3000, 10)]),
    ));
    let warn_frames = vec![(4, 4); 129];
    issues.extend(validate_animation_with_dims(
        "assets/images/anim2.anim.json",
        r#"{"animation_version":1,"source":{"kind":"file","path":"assets/images/anim2.webp"},"scale":0.25}"#,
        Some(&warn_frames),
    ));
    let error_frames = vec![(4, 4); 513];
    issues.extend(validate_animation_with_dims(
        "assets/images/anim3.anim.json",
        r#"{"animation_version":1,"source":{"kind":"file","path":"assets/images/anim3.webp"},"scale":0.25}"#,
        Some(&error_frames),
    ));
    for reason in vn_core::screens::SCREENS_REASONS {
        let mut params = std::collections::BTreeMap::new();
        params.insert("field".to_string(), "screens".to_string());
        params.insert("reason".to_string(), (*reason).to_string());
        match *reason {
            "invalid_id" | "duplicate_id" | "empty_section" | "unlocks_immediately" => {
                params.insert("id".to_string(), "sample_id".to_string());
            }
            "unknown_achievement" | "unknown_extra" => {
                params.insert("value".to_string(), "sample_value".to_string());
            }
            "version" | "text_too_long" | "range" => {
                params.insert("actual".to_string(), "1".to_string());
            }
            "unknown_variable" | "bool_ordering" | "value_type" => {
                params.insert("variable".to_string(), "sample_var".to_string());
            }
            "invalid_path" | "missing_asset" => {
                params.insert("asset".to_string(), "assets/images/sample.png".to_string());
            }
            _ => {}
        }
        issues.push(Issue {
            severity: if *reason == "empty_section" || *reason == "unlocks_immediately" {
                Severity::Warning
            } else {
                Severity::Error
            },
            kind: IssueKind::ScreensInvalid,
            reason: Some((*reason).to_string()),
            scene: None,
            step: None,
            field: "screens".into(),
            message: format!("screens fixture issue `{reason}`"),
            params,
            target: FixTarget::screens_field("screens", None),
        });
    }
    let mut rich_files: BTreeMap<String, String> = BTreeMap::new();
    rich_files.insert(
        "project.json".into(),
        r#"{"format_version":6,"title":"Rich","start_scene":"start","variables":[]}"#.into(),
    );
    let mut texts = vec![
        "{foo}".to_string(),
        "open {".to_string(),
        "{b}{/b}".repeat(129),
        "{}".into(),
        "{b}x{/b=1}".into(),
        "{/b}".into(),
        "{b}{i}x{/b}".into(),
        format!("{}x{}", "{b}".repeat(17), "{/b}".repeat(17)),
        "{shake}{shake}x{/shake}{/shake}".into(),
        "{b}x".into(),
        "{b=1}x{/b}".into(),
        "{color=red}x{/color}".into(),
        "{size=201%}x{/size}".into(),
        "{font=!}x{/font}".into(),
        "{font=nope}x{/font}".into(),
        "{w=11}".into(),
        "{speed=5}x{/speed}".into(),
        "{shake=0}x{/shake}".into(),
        "{wave=51}x{/wave}".into(),
    ];
    let steps: Vec<serde_json::Value> = texts
        .drain(..)
        .enumerate()
        .map(|(i, text)| serde_json::json!({"type":"line","id":format!("l{i}"),"text":text}))
        .collect();
    let scene = serde_json::json!({
        "id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},
        "steps":steps,
        "exit":{"type":"choice","options":[
            {"text":"Exit {w=1}x","target":"start"},
            {"text":"Exit {speed=2}x{/speed}","target":"start"}
        ]}
    });
    rich_files.insert("scenes/start.json".into(), scene.to_string());
    let rich_project = Project::from_files(rich_files).unwrap();
    let rich_assets = AssetIndex::from_paths(std::iter::empty::<&str>());
    issues.extend(
        validate(&rich_project, &rich_assets)
            .into_iter()
            .filter(|i| {
                matches!(
                    i.kind,
                    IssueKind::RichTextSyntax
                        | IssueKind::RichTextUnknownTag
                        | IssueKind::RichTextBadValue
                        | IssueKind::TextControlInChoice
                )
            }),
    );
    for (kind, reasons) in [
        (
            IssueKind::TransitionInvalid,
            vn_core::transitions::TRANSITION_REASONS,
        ),
        (
            IssueKind::HotspotInvalid,
            vn_core::validate::HOTSPOT_REASONS,
        ),
    ] {
        for reason in reasons {
            let mut params = BTreeMap::new();
            params.insert("field".to_string(), "v7".to_string());
            params.insert("reason".to_string(), (*reason).to_string());
            issues.push(Issue {
                severity: if matches!(
                    *reason,
                    "continue_transition"
                        | "unknown_target"
                        | "required_goto"
                        | "empty_examine"
                        | "conditional_required"
                        | "all_conditional"
                        | "all_hidden"
                        | "tiny_target"
                        | "overlap"
                        | "aspect_outside"
                ) {
                    Severity::Warning
                } else {
                    Severity::Error
                },
                kind,
                reason: Some((*reason).to_string()),
                scene: None,
                step: None,
                field: "v7".into(),
                message: format!("v7 fixture issue `{reason}`"),
                params,
                target: FixTarget::story_field("start", Some(0), Some("s1".into()), "v7"),
            });
        }
    }

    // --- Real validator fixtures for the remaining reason codes -----------
    // Theme probes: each probe is a real `theme::validate` pass, so params
    // come from the same code the editor runs on a user's project.
    let mut theme_probe = Theme::default();
    theme_probe.screen.base_width = 100;
    theme_probe.screen.base_height = 100;
    theme_probe.dialogue.r#box.color = "red".into();
    theme_probe.strings.menu.load = "x".repeat(201);
    theme_probe.fonts.player_choices = (0..4)
        .map(|i| PlayerFontChoice {
            id: format!("c{i}"),
            label: format!("Choice {i}"),
            ..Default::default()
        })
        .collect();
    theme_probe.menus.slider.knob_size = 1.0;
    theme_probe.transitions.scene.wait = true;
    issues.extend(vn_core::theme::validate(&theme_probe, &assets));

    let mut theme_probe = Theme::default();
    theme_probe.strings.menu.load = "bad\ntext".into();
    theme_probe.fonts.player_choices = vec![
        PlayerFontChoice {
            id: "dup".into(),
            label: "Dup".into(),
            path: Some("assets/fonts/ui.woff".into()),
            ..Default::default()
        },
        PlayerFontChoice {
            id: "dup".into(),
            label: "Dup 2".into(),
            ..Default::default()
        },
    ];
    issues.extend(vn_core::theme::validate(&theme_probe, &assets));

    let mut options = OptionsLayout::default();
    options.tabs.items.push(TabItem {
        id: String::new(),
        label_key: "options.tab.toggle".into(),
    });
    options.tabs.items.push(TabItem {
        id: "unused".into(),
        label_key: String::new(),
    });
    options.tabs.items.push(TabItem {
        id: "toggle".into(),
        label_key: "options.tab.toggle".into(),
    });
    options.groups.push(OptionGroup {
        id: "g".into(),
        tab: "toggle".into(),
        title_key: "options.group.display".into(),
        column: 0,
        items: vec!["bogus.setting".into()],
    });
    let mut theme_probe = Theme {
        options: Some(options),
        ..Theme::default()
    };
    theme_probe.strings.toasts.achievement = "Unlocked".into();
    issues.extend(vn_core::theme::validate(&theme_probe, &assets));

    let mut theme_probe = Theme::default();
    theme_probe.save_slots.thumbnail = Thumbnail::Large;
    theme_probe.save_slots.columns = 6;
    theme_probe.save_slots.rows = 6;
    theme_probe.save_slots.pages.enabled = true;
    theme_probe.save_slots.pages.manual_pages = 10;
    issues.extend(vn_core::theme::validate(&theme_probe, &assets));
    issues.push(vn_core::theme::parse_error_issue(
        "expected value at line 1 column 2",
    ));
    // Emitted by vn-export (web loading screen and player font budget).
    issues.push(Issue {
        severity: Severity::Warning,
        kind: IssueKind::ThemeValue,
        reason: Some("loader_image".into()),
        scene: None,
        step: None,
        field: "title.background".into(),
        message: "The title background is too large for the web loading screen.".into(),
        params: Default::default(),
        target: FixTarget::theme_field("title.background"),
    });
    issues.push(Issue {
        severity: Severity::Warning,
        kind: IssueKind::ThemeValue,
        reason: Some("player_font_size".into()),
        scene: None,
        step: None,
        field: "fonts.player_choices".into(),
        message: "Player font choices add too much data.".into(),
        params: [
            ("field".to_string(), "fonts.player_choices".to_string()),
            ("value".to_string(), "2200000".to_string()),
            ("reason".to_string(), "player_font_size".to_string()),
        ]
        .into(),
        target: FixTarget::theme_field("fonts.player_choices"),
    });

    // Animation sidecar validation and reference checks.
    let sidecar =
        r#"{"animation_version":1,"source":{"kind":"file","path":"assets/images/a.webp"}}"#;
    issues.extend(validate_animation_with_dims(
        "assets/images/wrong.anim",
        sidecar,
        None,
    ));
    issues.extend(validate_animation_with_dims(
        "assets/images/version.anim.json",
        r#"{"animation_version":2,"source":{"kind":"file","path":"assets/images/a.webp"}}"#,
        None,
    ));
    let collision_assets = AssetIndex::from_paths([
        "assets/images/collide.anim.json",
        "assets/images/collide.png",
    ]);
    issues.extend(animation_collision(
        "assets/images/collide.anim.json",
        &[],
        &collision_assets,
    ));
    issues.extend(check_animation_ref(
        &AssetIndex::default(),
        "assets/images/gone.anim.json",
    ));
    issues.extend(check_animation_ref(
        &AssetIndex::default(),
        "assets/images/plain.png",
    ));
    let mut sidecar_files: BTreeMap<String, String> = BTreeMap::new();
    sidecar_files.insert(
        "project.json".into(),
        r#"{"format_version":6,"title":"Sidecar","start_scene":"start","variables":[]}"#.into(),
    );
    sidecar_files.insert(
        "scenes/start.json".into(),
        r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
            {"type":"background","id":"bg","asset":"assets/images/no-sidecar.anim.json"}
        ],"exit":{"type":"end"}}"#
            .to_string(),
    );
    let sidecar_project = Project::from_files(sidecar_files).unwrap();
    let sidecar_assets = AssetIndex::from_paths(["assets/images/no-sidecar.anim.json"]);
    issues.extend(
        validate_with_animations(
            &sidecar_project,
            &sidecar_assets,
            &AnimationSources::default(),
        )
        .into_iter()
        .filter(|i| {
            i.kind == IssueKind::AnimationInvalid
                && i.params.get("reason").map(String::as_str) == Some("missing_sidecar")
        }),
    );
    issues.extend(validate_animation_with_dims(
        "assets/images/frames.anim.json",
        r#"{"animation_version":1,"source":{"kind":"sequence","frames":[]}}"#,
        None,
    ));
    issues.extend(validate_animation_with_dims(
        "assets/images/frames.anim.json",
        sidecar,
        Some(&[(4096, 4096)]),
    ));
    issues.extend(validate_animation_with_dims(
        "assets/images/frames.anim.json",
        sidecar,
        Some(&[(4, 4), (5, 5)]),
    ));
    issues.extend(validate_animation_with_dims(
        "assets/images/frames.anim.json",
        r#"{"animation_version":1,"source":{"kind":"sequence","frames":["assets/images/frames/0.webp","assets/images/frames/1.webp"]},"delays_ms":[10]}"#,
        Some(&[(4, 4), (4, 4)]),
    ));
    issues.extend(validate_animation_with_dims(
        "assets/images/frames.anim.json",
        r#"{"animation_version":1,"source":{"kind":"file","path":"assets/images/a.webp"},"delays_ms":[]}"#,
        None,
    ));
    issues.extend(validate_animation_with_dims(
        "assets/images/frames.anim.json",
        r#"{"animation_version":1,"source":{"kind":"file","path":"assets/images/a.webp"},"delays_ms":[5,10]}"#,
        Some(&[(4, 4), (4, 4)]),
    ));
    issues.extend(validate_animation_with_dims(
        "assets/images/frames.anim.json",
        r#"{"animation_version":1,"source":{"kind":"file","path":"assets/images/a.webp"},"loop_start":9}"#,
        Some(&[(4, 4), (4, 4)]),
    ));
    issues.extend(validate_animation_with_dims(
        "assets/images/frames.anim.json",
        r#"{"animation_version":1,"source":{"kind":"file","path":"assets/images/a.webp"},"rest_frame":9}"#,
        Some(&[(4, 4), (4, 4)]),
    ));
    issues.push(unreadable_frame_issue(
        "assets/images/frames.anim.json",
        "assets/images/a/0.webp",
    ));
    // Emitted by vn-export's animation atlas budget check.
    let mut budget_params = BTreeMap::new();
    budget_params.insert("field".into(), "scene:start".to_string());
    budget_params.insert("scene".into(), "start".to_string());
    budget_params.insert("reason".into(), "budget".to_string());
    budget_params.insert("actual".into(), "25.00".to_string());
    budget_params.insert("value".into(), "25000000".to_string());
    issues.push(Issue {
        severity: Severity::Error,
        kind: IssueKind::AnimationFrames,
        reason: Some("budget".into()),
        scene: Some("start".into()),
        step: None,
        field: "scene:start".into(),
        message: "Scene start keeps too much animation loaded at once.".into(),
        params: budget_params,
        target: FixTarget::story_scene("start"),
    });

    // Scene effects, inserts, captions and character references from a real
    // project validation pass.
    let mut probe_files: BTreeMap<String, String> = BTreeMap::new();
    probe_files.insert(
        "project.json".into(),
        r#"{"format_version":6,"title":"Probe","start_scene":"probe","variables":[]}"#.into(),
    );
    probe_files.insert(
        "characters/anna.json".into(),
        r#"{"id":"anna","display_name":"Anna","expressions":{"smile":"assets/images/bg.png"},"talk":{"nope":"assets/images/gone.anim.json"}}"#.into(),
    );
    let steps = vec![
        serde_json::json!({"type":"scene_effect","id":"fx","blur":25.0,"dim":2.0,"tint":"red","tint_strength":2.0,"desaturate":2.0,"duration_ms":6000}),
        serde_json::json!({"type":"line","id":"cap","text":"Hi","presentation":"caption","speaker":"anna","caption_style":"nope"}),
        serde_json::json!({"type":"line","id":"box","speaker":"anna","text":"Hi","caption_style":"nope"}),
        serde_json::json!({"type":"insert_show","id":"i_badid","insert":"Bad Insert","asset":"assets/images/bg.png"}),
        serde_json::json!({"type":"insert_show","id":"i_empty","insert":"empty"}),
        serde_json::json!({"type":"insert_show","id":"i_badpath","insert":"badpath","asset":"../bad.png"}),
        serde_json::json!({"type":"insert_show","id":"i_missing","insert":"missing","asset":"assets/images/gone.png"}),
        serde_json::json!({"type":"insert_show","id":"i_style","insert":"style","asset":"assets/images/bg.png","style":"nope"}),
        serde_json::json!({"type":"insert_show","id":"i_ghost","insert":"ghost","character":"ghost","expression":"smile"}),
        serde_json::json!({"type":"insert_show","id":"i_expr","insert":"expr","character":"anna","expression":"nope"}),
        serde_json::json!({"type":"insert_show","id":"i_aac","insert":"aac","asset":"assets/images/bg.png","character":"anna","expression":"smile"}),
        serde_json::json!({"type":"insert_show","id":"i_noexpr","insert":"noexpr","character":"anna"}),
        serde_json::json!({"type":"insert_show","id":"i_pos","insert":"pos","asset":"assets/images/bg.png","position":{"x":2.0,"y":0.5}}),
        serde_json::json!({"type":"insert_show","id":"i_width","insert":"width","asset":"assets/images/bg.png","width":2.0}),
        serde_json::json!({"type":"insert_show","id":"i_height","insert":"height","asset":"assets/images/bg.png","height":2.0}),
        serde_json::json!({"type":"insert_show","id":"i_kind","insert":"kind","asset":"assets/images/bg.png","transition":{"kind":"push"}}),
        serde_json::json!({"type":"insert_show","id":"i_dur","insert":"dur","asset":"assets/images/bg.png","transition":{"duration_ms":6000}}),
        serde_json::json!({"type":"insert_show","id":"i_scale","insert":"scale","asset":"assets/images/bg.png","transition":{"kind":"zoom","scale_from":9.0}}),
        serde_json::json!({"type":"insert_show","id":"i_phase","insert":"phase","asset":"assets/images/bg.png","transition":{"kind":"fade","phase":"in"}}),
        serde_json::json!({"type":"insert_show","id":"i_color","insert":"color","asset":"assets/images/bg.png","transition":{"color":"red"}}),
        serde_json::json!({"type":"insert_show","id":"i_dir","insert":"dir","asset":"assets/images/bg.png","transition":{"kind":"slide","direction":"in"}}),
        serde_json::json!({"type":"show","id":"show_x","character":"anna","expression":"smile","position":{"x":2.0,"y":0.5},"scale":1.0}),
        serde_json::json!({"type":"show","id":"show_y","character":"anna","expression":"smile","position":{"x":0.5,"y":5.0},"scale":1.0}),
        serde_json::json!({"type":"show","id":"show_scale","character":"anna","expression":"smile","position":"center","scale":9.0}),
    ];
    probe_files.insert(
        "scenes/probe.json".into(),
        serde_json::json!({
            "id":"probe","title":"Probe","graph_pos":{"x":0.0,"y":0.0},
            "steps":steps,"exit":{"type":"end"}
        })
        .to_string(),
    );
    let probe_project = Project::from_files(probe_files).unwrap();
    issues.extend(validate(&probe_project, &assets).into_iter().filter(|i| {
        matches!(
            i.kind,
            IssueKind::SceneEffectValue
                | IssueKind::InsertInvalidId
                | IssueKind::InsertMissingAsset
                | IssueKind::InsertInvalidAssetPath
                | IssueKind::InsertUnknownStyle
                | IssueKind::InsertValue
                | IssueKind::InsertEmptyShow
                | IssueKind::CaptionUnknownStyle
                | IssueKind::CaptionStyleIgnored
                | IssueKind::CaptionSpeakerForbidden
                | IssueKind::UnknownCharacter
                | IssueKind::UnknownExpression
                | IssueKind::CharacterPlacement
        )
    }));
    // Runtime-only codes are produced by the editor, not the validator.
    issues.push(Issue {
        severity: Severity::Error,
        kind: IssueKind::Cycle,
        reason: Some("runtime_stuck".into()),
        scene: Some("start".into()),
        step: None,
        field: "runtime".into(),
        message: "The story got stuck in scene start.".into(),
        params: [
            ("scene".to_string(), "start".to_string()),
            ("scene_title".to_string(), "Start".to_string()),
        ]
        .into(),
        target: FixTarget::story_scene("start"),
    });
    issues.push(Issue {
        severity: Severity::Warning,
        kind: IssueKind::MissingAsset,
        reason: Some("runtime_warning".into()),
        scene: None,
        step: None,
        field: "runtime".into(),
        message: "The preview reported a warning.".into(),
        params: Default::default(),
        target: FixTarget::none("global"),
    });
    for (reason, message) in [
        (
            "runtime_image_failed",
            "could not decode image `assets/images/bg.png`",
        ),
        (
            "runtime_audio_missing",
            "no OGG decoder for `assets/audio/theme.ogg`",
        ),
    ] {
        let path = if reason == "runtime_image_failed" {
            "assets/images/bg.png"
        } else {
            "assets/audio/theme.ogg"
        };
        issues.push(Issue {
            severity: Severity::Warning,
            kind: IssueKind::MissingAsset,
            reason: Some(reason.into()),
            scene: None,
            step: None,
            field: "runtime".into(),
            message: message.into(),
            params: [("asset".to_string(), path.to_string())].into(),
            target: FixTarget::asset(path),
        });
    }
    // Per-asset credits (format v10, #itrtuxc5): CC BY without an author, an
    // Other licence without terms, an entry for a missing file, a bad key.
    let mut credits_files: BTreeMap<String, String> = BTreeMap::new();
    credits_files.insert(
        "project.json".into(),
        r#"{"format_version":10,"title":"Credits","start_scene":"s","assets":{
        "assets/images/bg_roof.png":{"licence":"cc_by"},
        "assets/images/logo.png":{"licence":"other"},
        "assets/audio/gone.ogg":{"licence":"cc0"},
        "assets\\images\\win.png":{"licence":"own"}}}"#
            .to_string(),
    );
    credits_files.insert(
        "scenes/s.json".into(),
        r#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"end"}}"#
            .to_string(),
    );
    // A moment somewhere, so the empty `s` (exit `end`) gets `empty_scene`.
    credits_files.insert(
        "scenes/t.json".into(),
        r#"{"id":"t","title":"T","graph_pos":{"x":1.0,"y":0.0},"steps":[{"type":"line","id":"l","text":"Hi"}],"exit":{"type":"end"}}"#
            .to_string(),
    );
    let credits_project = Project::from_files(credits_files).unwrap();
    let credits_assets =
        AssetIndex::from_paths(["assets/images/bg_roof.png", "assets/images/logo.png"]);
    issues.extend(
        validate(&credits_project, &credits_assets)
            .into_iter()
            .filter(|i| i.field.starts_with("assets.") || i.kind == IssueKind::EmptyScene),
    );
    issues
}

#[test]
fn editor_issues_fixture_is_current() {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../vn-editor/ui/src/problems/__fixtures__/issues.json");
    let generated = serde_json::to_string_pretty(&fixture_issues()).unwrap() + "\n";
    if std::env::var("UPDATE_FIXTURES").ok().as_deref() == Some("1") {
        std::fs::write(&path, &generated).unwrap();
        return;
    }
    let committed = std::fs::read_to_string(&path).unwrap();
    assert_eq!(
        committed, generated,
        "run UPDATE_FIXTURES=1 cargo test -p vn-core --test issues_fixture"
    );
}

#[test]
fn fixture_issues_have_targets_and_manifest_codes() {
    let manifest: std::collections::BTreeSet<String> = vn_core::ISSUE_CODE_MANIFEST
        .iter()
        .map(|entry| entry.code.to_string())
        .collect();
    let issues = fixture_issues();
    assert!(!issues.is_empty());
    for issue in &issues {
        // The editor offers its own action for these: a runtime warning, and
        // "Remove entry" for a credit entry whose file is gone.
        let documented_none = matches!(
            issue.code().as_str(),
            "missing_asset.runtime_warning" | "missing_credits.unknown_asset"
        ) && matches!(issue.target, FixTarget::None { .. });
        assert!(
            !issue.target.is_none() || documented_none,
            "fixture issue `{}` has no target",
            issue.code()
        );
        assert!(
            manifest.contains(&issue.code()),
            "fixture issue code `{}` is missing from ISSUE_CODE_MANIFEST",
            issue.code()
        );
        assert!(
            issue.reason.is_some() || !issue.params.contains_key("reason"),
            "fixture issue `{}` has params.reason but no structured reason",
            issue.code()
        );
    }
}

#[test]
fn rich_reasons_are_all_in_fixture() {
    let issues = fixture_issues();
    for reason in vn_core::rich::RICH_SYNTAX_REASONS {
        assert!(
            issues.iter().any(|i| i.kind == IssueKind::RichTextSyntax
                && i.params.get("reason").map(String::as_str) == Some(*reason)),
            "missing syntax reason {reason}"
        );
    }
    for reason in vn_core::rich::RICH_BAD_VALUE_REASONS {
        assert!(
            issues.iter().any(|i| i.kind == IssueKind::RichTextBadValue
                && i.params.get("reason").map(String::as_str) == Some(*reason)),
            "missing bad value reason {reason}"
        );
    }
    assert!(issues
        .iter()
        .any(|i| i.kind == IssueKind::TextControlInChoice));
}

#[test]
fn every_reason_code_has_fixture() {
    let issues = fixture_issues();
    let present: std::collections::BTreeSet<String> =
        issues.iter().map(|issue| issue.code()).collect();
    let family_kinds: Vec<IssueKind> = vn_core::ISSUE_CODE_MANIFEST
        .iter()
        .filter_map(|entry| entry.kind.filter(|_| entry.reason.is_some()))
        .collect();
    for entry in vn_core::ISSUE_CODE_MANIFEST {
        let Some(kind) = entry.kind else { continue };
        if entry.reason.is_none() && family_kinds.contains(&kind) {
            continue;
        }
        assert!(
            present.contains(entry.code),
            "missing fixture for manifest code `{}`",
            entry.code
        );
    }
}
