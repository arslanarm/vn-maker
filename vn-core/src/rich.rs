//! Lenient rich-text parser (`{b}`, `{color=#rrggbb}`, `{w=0.5}`, `{shake}`...).
//!
//! One implementation in `vn-core`; the player lays out the resulting runs and
//! controls, the editor highlights spans through `vn-core-wasm`, and validation
//! turns parser diagnostics into structured issues. Runtime parsing is lenient:
//! malformed tags become literal text and unclosed tags close at end of line.

use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};

use crate::validate::IssueKind;

pub const MAX_DEPTH: usize = 16;
pub const MAX_TAGS: usize = 256;
pub const MIN_SIZE_PERCENT: f64 = 50.0;
pub const MAX_SIZE_PERCENT: f64 = 200.0;
pub const MIN_SPEED: f64 = 0.25;
pub const MAX_SPEED: f64 = 4.0;
pub const MAX_WAIT_SECONDS: f64 = 10.0;
pub const MIN_SHAKE: f64 = 1.0;
pub const MAX_SHAKE: f64 = 25.0;
pub const DEFAULT_SHAKE: f64 = 8.0;
pub const MIN_WAVE: f64 = 1.0;
pub const MAX_WAVE: f64 = 50.0;
pub const DEFAULT_WAVE: f64 = 10.0;

pub const RICH_SYNTAX_REASONS: &[&str] = &[
    "unmatched_brace",
    "tag_count",
    "invalid_tag",
    "closing_value",
    "unexpected_close",
    "mismatched_close",
    "depth",
    "nested_motion",
    "unclosed",
];
pub const RICH_BAD_VALUE_REASONS: &[&str] = &[
    "unexpected_value",
    "invalid_color",
    "invalid_size",
    "invalid_font",
    "unknown_font",
    "invalid_wait",
    "invalid_speed",
    "invalid_shake",
    "invalid_wave",
];

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct RichSpan {
    pub start_byte: usize,
    pub end_byte: usize,
    pub start_char: usize,
    pub end_char: usize,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct RichRun {
    pub text: String,
    pub bold: bool,
    pub italic: bool,
    pub underline: bool,
    pub strike: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    /// Cumulative relative size in percent (nested `{size}` multiplies; runtime
    /// clamps 50..200 of the theme base × text_scale).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub font: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shake: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wave: Option<f64>,
    pub span: RichSpan,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RichControlKind {
    Wait,
    Speed,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct RichControl {
    pub kind: RichControlKind,
    pub value: f64,
    /// Visible character index where this zero-width event happens.
    pub char_index: usize,
    pub span: RichSpan,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct RichTag {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value: Option<String>,
    pub closing: bool,
    pub span: RichSpan,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RichDiagnosticKind {
    Syntax,
    UnknownTag,
    BadValue,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct RichDiagnostic {
    pub kind: RichDiagnosticKind,
    pub reason: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tag: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value: Option<String>,
    pub span: RichSpan,
    pub line: usize,
    pub column: usize,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct RichText {
    pub runs: Vec<RichRun>,
    pub controls: Vec<RichControl>,
    pub plain_text: String,
    pub tags: Vec<RichTag>,
    pub diagnostics: Vec<RichDiagnostic>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct RichIssue {
    pub kind: IssueKind,
    pub message: String,
    pub params: BTreeMap<String, String>,
}

#[derive(Clone, Debug)]
struct Frame {
    name: String,
    value: Option<f64>,
    text_value: Option<String>,
}

#[derive(Clone, Debug, Default)]
struct Current {
    bold: bool,
    italic: bool,
    underline: bool,
    strike: bool,
    color: Option<String>,
    size: Option<f64>,
    font: Option<String>,
    shake: Option<f64>,
    wave: Option<f64>,
}

fn line_col(text: &str, byte: usize) -> (usize, usize) {
    let prefix = &text[..byte.min(text.len())];
    let line = prefix.chars().filter(|&c| c == '\n').count() + 1;
    let column = prefix
        .rsplit('\n')
        .next()
        .map(|tail| tail.chars().count() + 1)
        .unwrap_or(1);
    (line, column)
}

fn state_from_stack(stack: &[Frame]) -> Current {
    let mut current = Current::default();
    let mut size = 100.0;
    let mut has_size = false;
    for frame in stack {
        match frame.name.as_str() {
            "b" => current.bold = true,
            "i" => current.italic = true,
            "u" => current.underline = true,
            "s" => current.strike = true,
            "color" => current.color = frame.text_value.clone(),
            "font" => current.font = frame.text_value.clone(),
            "shake" => current.shake = frame.value,
            "wave" => current.wave = frame.value,
            "size" => {
                has_size = true;
                size *= frame.value.unwrap_or(100.0) / 100.0;
            }
            _ => {}
        }
    }
    current.size = has_size.then_some(size);
    current
}

fn parse_bool_style(name: &str) -> bool {
    matches!(name, "b" | "i" | "u" | "s")
}

fn is_known_tag(name: &str) -> bool {
    matches!(
        name,
        "b" | "i" | "u" | "s" | "color" | "size" | "font" | "w" | "speed" | "shake" | "wave"
    )
}

fn parse_number(raw: &str) -> Option<f64> {
    let value = raw.trim().parse::<f64>().ok()?;
    value.is_finite().then_some(value)
}

fn valid_color(value: &str) -> bool {
    let Some(hex) = value.strip_prefix('#') else {
        return false;
    };
    (hex.len() == 3 || hex.len() == 6) && hex.chars().all(|c| c.is_ascii_hexdigit())
}

fn valid_font_id(value: &str) -> bool {
    !value.is_empty()
        && value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

/// Parse rich text leniently. The result always has runs/plain text even when
/// diagnostics are present; validation reports those diagnostics as errors.
pub fn parse(text: &str) -> RichText {
    let mut out = RichText::default();
    let mut stack: Vec<Frame> = Vec::new();
    let mut ignored_closes: Vec<String> = Vec::new();
    let mut tags_seen = 0usize;
    let mut tag_overflow_reported = false;

    let mut buffer = String::new();
    let mut buffer_start_byte = 0usize;
    let mut buffer_start_char = 0usize;
    let mut source_char = 0usize;
    let mut visible_char = 0usize;
    let mut byte = 0usize;

    let flush = |out: &mut RichText,
                 buffer: &mut String,
                 current: &Current,
                 start_byte: usize,
                 start_char: usize,
                 end_byte: usize,
                 end_char: usize| {
        if buffer.is_empty() {
            return;
        }
        out.plain_text.push_str(buffer);
        out.runs.push(RichRun {
            text: std::mem::take(buffer),
            bold: current.bold,
            italic: current.italic,
            underline: current.underline,
            strike: current.strike,
            color: current.color.clone(),
            size: current.size,
            font: current.font.clone(),
            shake: current.shake,
            wave: current.wave,
            span: RichSpan {
                start_byte,
                end_byte,
                start_char,
                end_char,
            },
        });
    };

    while byte < text.len() {
        let ch = text[byte..].chars().next().unwrap();
        let ch_len = ch.len_utf8();
        if ch != '{' {
            if buffer.is_empty() {
                buffer_start_byte = byte;
                buffer_start_char = source_char;
            }
            buffer.push(ch);
            byte += ch_len;
            source_char += 1;
            visible_char += 1;
            continue;
        }
        if text[byte + 1..].starts_with('{') {
            if buffer.is_empty() {
                buffer_start_byte = byte;
                buffer_start_char = source_char;
            }
            buffer.push('{');
            byte += 2;
            source_char += 2;
            visible_char += 1;
            continue;
        }
        let next_close = text[byte + 1..].find('}');
        let next_open = text[byte + 1..].find('{');
        let stolen = matches!((next_open, next_close), (Some(open), Some(close)) if open < close);
        let Some(rel_end) = next_close.filter(|_| !stolen) else {
            let (line, column) = line_col(text, byte);
            out.diagnostics.push(RichDiagnostic {
                kind: RichDiagnosticKind::Syntax,
                reason: "unmatched_brace".into(),
                tag: None,
                value: None,
                span: RichSpan {
                    start_byte: byte,
                    end_byte: byte + 1,
                    start_char: source_char,
                    end_char: source_char + 1,
                },
                line,
                column,
            });
            if buffer.is_empty() {
                buffer_start_byte = byte;
                buffer_start_char = source_char;
            }
            buffer.push('{');
            byte += 1;
            source_char += 1;
            visible_char += 1;
            continue;
        };
        let end = byte + 1 + rel_end;
        let tag_end_byte = end + 1;
        let raw = &text[byte..tag_end_byte];
        let content = &text[byte + 1..end];
        let tag_chars = raw.chars().count();
        let span = RichSpan {
            start_byte: byte,
            end_byte: tag_end_byte,
            start_char: source_char,
            end_char: source_char + tag_chars,
        };
        let tag_line_col = line_col(text, byte);
        flush(
            &mut out,
            &mut buffer,
            &state_from_stack(&stack),
            buffer_start_byte,
            buffer_start_char,
            byte,
            source_char,
        );
        tags_seen += 1;
        if tags_seen > MAX_TAGS {
            if !tag_overflow_reported {
                tag_overflow_reported = true;
                out.diagnostics.push(RichDiagnostic {
                    kind: RichDiagnosticKind::Syntax,
                    reason: "tag_count".into(),
                    tag: None,
                    value: None,
                    span,
                    line: tag_line_col.0,
                    column: tag_line_col.1,
                });
            }
            buffer_start_byte = byte;
            buffer_start_char = source_char;
            buffer.push_str(raw);
            byte = tag_end_byte;
            source_char += tag_chars;
            visible_char += tag_chars;
            continue;
        }

        let (closing, rest) = if let Some(rest) = content.strip_prefix('/') {
            (true, rest)
        } else {
            (false, content)
        };
        let (raw_name, raw_value) = match rest.split_once('=') {
            Some((name, value)) => (name, Some(value)),
            None => (rest, None),
        };
        let name = raw_name.trim();
        let value = raw_value.map(str::trim);
        let syntax_error = |out: &mut RichText, reason: &str| {
            out.diagnostics.push(RichDiagnostic {
                kind: RichDiagnosticKind::Syntax,
                reason: reason.into(),
                tag: (!name.is_empty()).then(|| name.to_string()),
                value: value.map(str::to_string),
                span,
                line: tag_line_col.0,
                column: tag_line_col.1,
            });
        };
        let bad_value = |out: &mut RichText, reason: &str, value_opt: Option<&str>| {
            out.diagnostics.push(RichDiagnostic {
                kind: RichDiagnosticKind::BadValue,
                reason: reason.into(),
                tag: Some(name.to_string()),
                value: value_opt
                    .map(str::to_string)
                    .or_else(|| value.map(str::to_string)),
                span,
                line: tag_line_col.0,
                column: tag_line_col.1,
            });
        };

        if name.is_empty()
            || name.contains(char::is_whitespace)
            || name.contains('{')
            || name.contains('}')
        {
            syntax_error(&mut out, "invalid_tag");
            buffer_start_byte = byte;
            buffer_start_char = source_char;
            buffer.push_str(raw);
            byte = tag_end_byte;
            source_char += tag_chars;
            visible_char += tag_chars;
            continue;
        }
        if !is_known_tag(name) {
            out.diagnostics.push(RichDiagnostic {
                kind: RichDiagnosticKind::UnknownTag,
                reason: "unknown_tag".into(),
                tag: Some(name.into()),
                value: value.map(str::to_string),
                span,
                line: tag_line_col.0,
                column: tag_line_col.1,
            });
            buffer_start_byte = byte;
            buffer_start_char = source_char;
            buffer.push_str(raw);
            byte = tag_end_byte;
            source_char += tag_chars;
            visible_char += tag_chars;
            continue;
        }
        let mut literal = false;
        if closing {
            if value.is_some() {
                syntax_error(&mut out, "closing_value");
                literal = true;
            } else if name == "w" {
                syntax_error(&mut out, "unexpected_close");
                literal = true;
            } else if let Some(pos) = stack.iter().rposition(|frame| frame.name == name) {
                if pos + 1 != stack.len() {
                    syntax_error(&mut out, "mismatched_close");
                }
                let removed = stack.remove(pos);
                if removed.name == "speed" {
                    let current_speed = stack
                        .iter()
                        .rev()
                        .find(|frame| frame.name == "speed")
                        .and_then(|frame| frame.value)
                        .unwrap_or(1.0);
                    out.controls.push(RichControl {
                        kind: RichControlKind::Speed,
                        value: current_speed,
                        char_index: visible_char,
                        span,
                    });
                }
            } else if let Some(pos) = ignored_closes.iter().rposition(|tag| tag == name) {
                ignored_closes.remove(pos);
                literal = true;
            } else {
                syntax_error(&mut out, "unexpected_close");
                literal = true;
            }
        } else if parse_bool_style(name) {
            if value.is_some() {
                bad_value(&mut out, "unexpected_value", None);
                literal = true;
            } else if stack.len() >= MAX_DEPTH {
                syntax_error(&mut out, "depth");
                literal = true;
            } else {
                stack.push(Frame {
                    name: name.into(),
                    value: None,
                    text_value: None,
                });
            }
        } else {
            match name {
                "color" => {
                    if let Some(value) = value.filter(|value| valid_color(value)) {
                        if stack.len() >= MAX_DEPTH {
                            syntax_error(&mut out, "depth");
                            literal = true;
                        } else {
                            stack.push(Frame {
                                name: "color".into(),
                                value: None,
                                text_value: Some(value.to_string()),
                            });
                        }
                    } else {
                        bad_value(&mut out, "invalid_color", value);
                        literal = true;
                    }
                }
                "size" => {
                    let parsed = value
                        .and_then(|raw| raw.strip_suffix('%'))
                        .and_then(parse_number)
                        .filter(|value| (MIN_SIZE_PERCENT..=MAX_SIZE_PERCENT).contains(value));
                    if let Some(percent) = parsed {
                        if stack.len() >= MAX_DEPTH {
                            syntax_error(&mut out, "depth");
                            literal = true;
                        } else {
                            stack.push(Frame {
                                name: "size".into(),
                                value: Some(percent),
                                text_value: None,
                            });
                        }
                    } else {
                        bad_value(&mut out, "invalid_size", value);
                        literal = true;
                    }
                }
                "font" => {
                    if let Some(value) = value.filter(|value| valid_font_id(value)) {
                        if stack.len() >= MAX_DEPTH {
                            syntax_error(&mut out, "depth");
                            literal = true;
                        } else {
                            stack.push(Frame {
                                name: "font".into(),
                                value: None,
                                text_value: Some(value.to_string()),
                            });
                        }
                    } else {
                        bad_value(&mut out, "invalid_font", value);
                        literal = true;
                    }
                }
                "w" => {
                    let parsed = value
                        .and_then(parse_number)
                        .filter(|value| (0.0..=MAX_WAIT_SECONDS).contains(value));
                    if let Some(seconds) = parsed {
                        out.controls.push(RichControl {
                            kind: RichControlKind::Wait,
                            value: seconds,
                            char_index: visible_char,
                            span,
                        });
                    } else {
                        bad_value(&mut out, "invalid_wait", value);
                        literal = true;
                    }
                }
                "speed" => {
                    let parsed = value
                        .and_then(parse_number)
                        .filter(|value| (MIN_SPEED..=MAX_SPEED).contains(value));
                    if let Some(multiplier) = parsed {
                        if stack.len() >= MAX_DEPTH {
                            syntax_error(&mut out, "depth");
                            literal = true;
                        } else {
                            stack.push(Frame {
                                name: "speed".into(),
                                value: Some(multiplier),
                                text_value: None,
                            });
                            out.controls.push(RichControl {
                                kind: RichControlKind::Speed,
                                value: multiplier,
                                char_index: visible_char,
                                span,
                            });
                        }
                    } else {
                        bad_value(&mut out, "invalid_speed", value);
                        literal = true;
                    }
                }
                "shake" | "wave" => {
                    let (default, min, max, reason) = if name == "shake" {
                        (DEFAULT_SHAKE, MIN_SHAKE, MAX_SHAKE, "invalid_shake")
                    } else {
                        (DEFAULT_WAVE, MIN_WAVE, MAX_WAVE, "invalid_wave")
                    };
                    let parsed = match value {
                        Some(raw) => parse_number(raw).filter(|v| (min..=max).contains(v)),
                        None => Some(default),
                    };
                    if let Some(amount) = parsed {
                        if stack.iter().any(|frame| frame.name == name) {
                            syntax_error(&mut out, "nested_motion");
                            literal = true;
                        } else if stack.len() >= MAX_DEPTH {
                            syntax_error(&mut out, "depth");
                            literal = true;
                        } else {
                            stack.push(Frame {
                                name: name.into(),
                                value: Some(amount),
                                text_value: None,
                            });
                        }
                    } else {
                        bad_value(&mut out, reason, value);
                        literal = true;
                    }
                }
                _ => unreachable!(),
            }
        }
        if literal && !closing {
            ignored_closes.push(name.to_string());
        }
        if !literal {
            out.tags.push(RichTag {
                name: name.to_string(),
                value: value.map(str::to_string),
                closing,
                span,
            });
        } else {
            buffer_start_byte = byte;
            buffer_start_char = source_char;
            buffer.push_str(raw);
            visible_char += tag_chars;
        }
        byte = tag_end_byte;
        source_char += tag_chars;
    }
    flush(
        &mut out,
        &mut buffer,
        &state_from_stack(&stack),
        buffer_start_byte,
        buffer_start_char,
        text.len(),
        source_char,
    );
    // Unclosed tags close at end of line for runtime; validation reports them.
    for frame in &stack {
        out.diagnostics.push(RichDiagnostic {
            kind: RichDiagnosticKind::Syntax,
            reason: "unclosed".into(),
            tag: Some(frame.name.clone()),
            value: None,
            span: RichSpan {
                start_byte: text.len(),
                end_byte: text.len(),
                start_char: source_char,
                end_char: source_char,
            },
            line: line_col(text, text.len()).0,
            column: line_col(text, text.len()).1,
        });
    }
    out
}

/// Escape literal `{` as `{{` for the project/save v6/v2 migrations and
/// rich-text sources. Used by both migrations so they can never drift.
pub fn escape_braces(text: &str) -> String {
    text.replace('{', "{{")
}

pub fn plain_text(text: &str) -> String {
    parse(text).plain_text
}

/// Built-in font roles; theme player-choice ids are supplied by the caller.
pub fn default_fonts() -> BTreeSet<String> {
    ["dialogue", "name", "ui"]
        .into_iter()
        .map(str::to_string)
        .collect()
}

fn diagnostic_issue(d: &RichDiagnostic) -> RichIssue {
    let mut params = BTreeMap::new();
    params.insert("reason".into(), d.reason.clone());
    params.insert(
        "span".into(),
        format!("{}..{}", d.span.start_char, d.span.end_char),
    );
    params.insert("line".into(), d.line.to_string());
    params.insert("column".into(), d.column.to_string());
    if let Some(tag) = &d.tag {
        params.insert("tag".into(), tag.clone());
    }
    if let Some(value) = &d.value {
        params.insert("value".into(), value.clone());
    }
    let (kind, label) = match d.kind {
        RichDiagnosticKind::Syntax => (IssueKind::RichTextSyntax, "rich text syntax"),
        RichDiagnosticKind::UnknownTag => (IssueKind::RichTextUnknownTag, "unknown rich text tag"),
        RichDiagnosticKind::BadValue => (IssueKind::RichTextBadValue, "bad rich text value"),
    };
    let tag = d.tag.as_deref().unwrap_or("");
    RichIssue {
        kind,
        message: format!(
            "{label}: {} at line {}, column {} (tag `{tag}`).",
            d.reason, d.line, d.column
        ),
        params,
    }
}

/// Validate rich text and return structured issues (without scene/step/field).
/// `choice` enables the choices rule (control tags are errors there).
pub fn validate_text(
    text: &str,
    choice: bool,
    allowed_fonts: Option<&BTreeSet<String>>,
) -> Vec<RichIssue> {
    let parsed = parse(text);
    let mut issues: Vec<RichIssue> = parsed.diagnostics.iter().map(diagnostic_issue).collect();
    let defaults = default_fonts();
    let fonts = allowed_fonts.unwrap_or(&defaults);
    for tag in &parsed.tags {
        if tag.name == "font" && !tag.closing {
            if let Some(font) = &tag.value {
                if !fonts.contains(font) {
                    let mut params = BTreeMap::new();
                    params.insert("reason".into(), "unknown_font".into());
                    params.insert("tag".into(), "font".into());
                    params.insert("value".into(), font.clone());
                    params.insert(
                        "span".into(),
                        format!("{}..{}", tag.span.start_char, tag.span.end_char),
                    );
                    let (line, column) = line_col(text, tag.span.start_byte);
                    params.insert("line".into(), line.to_string());
                    params.insert("column".into(), column.to_string());
                    issues.push(RichIssue {
                        kind: IssueKind::RichTextBadValue,
                        message: format!(
                            "Rich text uses unknown font `{font}`; use a theme role or player font choice id."
                        ),
                        params,
                    });
                }
            }
        }
        if choice && (tag.name == "w" || tag.name == "speed") {
            let mut params = BTreeMap::new();
            params.insert("reason".into(), "control_in_choice".into());
            params.insert("tag".into(), tag.name.clone());
            params.insert("tag_source".into(), format!("{{{}}}", tag.name));
            if let Some(value) = &tag.value {
                params.insert("value".into(), value.clone());
            }
            params.insert(
                "span".into(),
                format!("{}..{}", tag.span.start_char, tag.span.end_char),
            );
            let (line, column) = line_col(text, tag.span.start_byte);
            params.insert("line".into(), line.to_string());
            params.insert("column".into(), column.to_string());
            issues.push(RichIssue {
                kind: IssueKind::TextControlInChoice,
                message: format!(
                    "Choice labels cannot use timing control tag {{{}}}.",
                    tag.name
                ),
                params,
            });
        }
    }
    issues
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_styles_controls_motion_and_escapes() {
        let parsed = parse("Hi {{x} {b}B{/b} {color=#f00}R{/color} {size=150%}big{size=120%}!{/size}{/size} {font=name}N{/font} {shake}j{/shake}{wave=20}w{/wave}{w=0.5}{speed=2}x{/speed}");
        assert_eq!(parsed.plain_text, "Hi {x} B R big! N jwx");
        assert!(parsed.diagnostics.is_empty(), "{:?}", parsed.diagnostics);
        let b = parsed.runs.iter().find(|r| r.text == "B").unwrap();
        assert!(b.bold);
        let r = parsed.runs.iter().find(|r| r.text == "R").unwrap();
        assert_eq!(r.color.as_deref(), Some("#f00"));
        let big = parsed.runs.iter().find(|r| r.text == "big").unwrap();
        assert_eq!(big.size, Some(150.0));
        let nested = parsed.runs.iter().find(|r| r.text == "!").unwrap();
        assert_eq!(nested.size, Some(180.0));
        let j = parsed.runs.iter().find(|r| r.text == "j").unwrap();
        assert_eq!(j.shake, Some(DEFAULT_SHAKE));
        let w = parsed.runs.iter().find(|r| r.text == "w").unwrap();
        assert_eq!(w.wave, Some(20.0));
        let font = parsed.runs.iter().find(|r| r.text == "N").unwrap();
        assert_eq!(font.font.as_deref(), Some("name"));
        assert_eq!(parsed.controls.len(), 3);
        assert_eq!(parsed.controls[0].kind, RichControlKind::Wait);
        assert_eq!(parsed.controls[0].value, 0.5);
        assert_eq!(parsed.controls[1].kind, RichControlKind::Speed);
        assert_eq!(parsed.controls[1].value, 2.0);
        assert_eq!(parsed.controls[2].value, 1.0);
    }

    #[test]
    fn handles_cjk_and_multibyte_spans() {
        let parsed = parse("你好{b}世界{/b}!");
        assert_eq!(parsed.plain_text, "你好世界!");
        let run = parsed.runs.iter().find(|r| r.text == "世界").unwrap();
        assert!(run.bold);
        assert_eq!(run.span.start_char, 5);
        assert_eq!(run.span.end_char, 7);
        assert_eq!(run.span.start_byte, "你好".len() + "{b}".len());
        let tag = parsed
            .tags
            .iter()
            .find(|t| t.name == "b" && !t.closing)
            .unwrap();
        assert_eq!(tag.span.start_char, 2);
        assert_eq!(tag.span.end_char, 5);
    }

    #[test]
    fn lenient_runtime_and_structured_validation() {
        // malformed tag becomes literal text; unclosed closes at end.
        let parsed = parse("a {foo} b {b}bold");
        assert_eq!(parsed.plain_text, "a {foo} b bold");
        assert!(
            parsed
                .runs
                .iter()
                .find(|r| r.text.contains("bold"))
                .unwrap()
                .bold
        );

        let cases = [
            ("{foo}", RichDiagnosticKind::UnknownTag, "unknown_tag"),
            ("{color=red}", RichDiagnosticKind::BadValue, "invalid_color"),
            ("{size=300%}", RichDiagnosticKind::BadValue, "invalid_size"),
            ("{size=120}", RichDiagnosticKind::BadValue, "invalid_size"),
            ("{font=}", RichDiagnosticKind::BadValue, "invalid_font"),
            ("{w=20}", RichDiagnosticKind::BadValue, "invalid_wait"),
            ("{speed=5}", RichDiagnosticKind::BadValue, "invalid_speed"),
            ("{shake=0}", RichDiagnosticKind::BadValue, "invalid_shake"),
            ("{wave=60}", RichDiagnosticKind::BadValue, "invalid_wave"),
            (
                "{shake}{shake}x{/shake}{/shake}",
                RichDiagnosticKind::Syntax,
                "nested_motion",
            ),
            ("{b}x{/i}", RichDiagnosticKind::Syntax, "unexpected_close"),
            ("{b}x{/b", RichDiagnosticKind::Syntax, "unmatched_brace"),
            ("{b}x", RichDiagnosticKind::Syntax, "unclosed"),
            ("{w=1} {w=2} x", RichDiagnosticKind::Syntax, "control"),
        ];
        for (text, kind, reason) in cases {
            let parsed = parse(text);
            let _ = &parsed;
            if reason == "control" {
                let issues = validate_text(text, true, None);
                assert!(
                    issues
                        .iter()
                        .any(|i| i.kind == IssueKind::TextControlInChoice),
                    "{text}: {issues:?}"
                );
            } else {
                let issues = validate_text(text, false, None);
                assert!(
                    issues.iter().any(|i| i.kind
                        == match kind {
                            RichDiagnosticKind::Syntax => IssueKind::RichTextSyntax,
                            RichDiagnosticKind::UnknownTag => IssueKind::RichTextUnknownTag,
                            RichDiagnosticKind::BadValue => IssueKind::RichTextBadValue,
                        }
                        && i.params.get("reason").map(String::as_str) == Some(reason)),
                    "{text}/{reason}: {issues:?}"
                );
            }
        }
    }

    #[test]
    fn font_validation_uses_roles_and_extra_choices() {
        let issues = validate_text("{font=nope}x{/font}", false, None);
        assert!(issues.iter().any(|i| i.kind == IssueKind::RichTextBadValue
            && i.params.get("reason").map(String::as_str) == Some("unknown_font")));
        let mut fonts = default_fonts();
        fonts.insert("reader".into());
        assert!(validate_text("{font=reader}x{/font}", false, Some(&fonts)).is_empty());
        assert!(validate_text("{font=ui}x{/font}", false, Some(&fonts)).is_empty());
    }

    #[test]
    fn depth_and_tag_count_limits() {
        let deep = format!("{}x{}", "{b}".repeat(17), "{/b}".repeat(17));
        let issues = validate_text(&deep, false, None);
        assert!(issues
            .iter()
            .any(|i| i.params.get("reason").map(String::as_str) == Some("depth")));
        let many = format!("{}x", "{b}{/b}".repeat(129));
        let issues = validate_text(&many, false, None);
        assert!(issues
            .iter()
            .any(|i| i.params.get("reason").map(String::as_str) == Some("tag_count")));
    }

    #[test]
    fn choices_allow_inline_and_motion_but_reject_controls() {
        let allowed = "{b}B{/b} {color=#0f0}C{/color} {shake}S{/shake} {wave=12}W{/wave}";
        assert!(validate_text(allowed, true, None).is_empty());
        let issues = validate_text("{w=1}x", true, None);
        assert!(issues
            .iter()
            .any(|i| i.kind == IssueKind::TextControlInChoice));
        let issues = validate_text("{speed=2}x{/speed}", true, None);
        assert!(issues
            .iter()
            .any(|i| i.kind == IssueKind::TextControlInChoice));
    }
}

#[cfg(test)]
mod fixture_tests {
    use super::*;

    #[test]
    fn shared_rich_text_fixture() {
        let text = include_str!("../tests/fixtures/rich-text-cases.json");
        let cases: Vec<serde_json::Value> = serde_json::from_str(text).unwrap();
        assert!(!cases.is_empty());
        for case in cases {
            let source = case["text"].as_str().unwrap();
            let parsed = parse(source);
            assert_eq!(
                parsed.plain_text,
                case["plain"].as_str().unwrap(),
                "{}",
                case["name"]
            );
            for expected in case["runs"].as_array().unwrap() {
                let needle = expected["text"].as_str().unwrap();
                let run = parsed
                    .runs
                    .iter()
                    .find(|run| run.text == needle)
                    .unwrap_or_else(|| panic!("{}: run {needle} missing", case["name"]));
                assert_eq!(
                    run.bold,
                    expected["bold"].as_bool().unwrap_or(false),
                    "{}",
                    case["name"]
                );
                assert_eq!(
                    run.color.as_deref(),
                    expected["color"].as_str(),
                    "{}",
                    case["name"]
                );
                assert_eq!(run.size, expected["size"].as_f64(), "{}", case["name"]);
                assert_eq!(
                    run.font.as_deref(),
                    expected["font"].as_str(),
                    "{}",
                    case["name"]
                );
                assert_eq!(run.shake, expected["shake"].as_f64(), "{}", case["name"]);
                assert_eq!(run.wave, expected["wave"].as_f64(), "{}", case["name"]);
            }
            let expected_controls = case["controls"].as_array().unwrap();
            assert_eq!(
                parsed.controls.len(),
                expected_controls.len(),
                "{}",
                case["name"]
            );
            for (control, expected) in parsed.controls.iter().zip(expected_controls) {
                let kind = match control.kind {
                    RichControlKind::Wait => "wait",
                    RichControlKind::Speed => "speed",
                };
                assert_eq!(kind, expected["kind"].as_str().unwrap(), "{}", case["name"]);
                assert_eq!(
                    control.value,
                    expected["value"].as_f64().unwrap(),
                    "{}",
                    case["name"]
                );
            }
            let expected_diags: Vec<String> = case["diagnostics"]
                .as_array()
                .unwrap()
                .iter()
                .map(|v| v.as_str().unwrap().to_string())
                .collect();
            let actual_diags: Vec<String> = parsed
                .diagnostics
                .iter()
                .map(|d| d.reason.clone())
                .collect();
            assert_eq!(actual_diags, expected_diags, "{}", case["name"]);
        }
    }
    #[test]
    fn literal_tags_are_not_reported_as_accepted_tags() {
        let parsed = parse("{font=Foo Bar}x{/font}");
        assert!(parsed.tags.is_empty(), "{:?}", parsed.tags);
        let issues = validate_text("{font=Foo Bar}x{/font}", false, None);
        assert!(issues.iter().any(|i| i.kind == IssueKind::RichTextBadValue
            && i.params.get("reason").map(String::as_str) == Some("invalid_font")));
        assert!(!issues
            .iter()
            .any(|i| i.params.get("reason").map(String::as_str) == Some("unknown_font")));
        assert!(!issues
            .iter()
            .any(|i| i.params.get("reason").map(String::as_str) == Some("unexpected_close")));
    }

    #[test]
    fn mismatched_closers_keep_outer_frames_and_emit_speed_reset() {
        let parsed = parse("{b}{speed=2}x{/b}y{/speed}");
        assert_eq!(parsed.plain_text, "xy");
        assert_eq!(parsed.controls.len(), 2);
        assert_eq!(parsed.controls[1].kind, RichControlKind::Speed);
        assert_eq!(parsed.controls[1].value, 1.0);
        assert!(parse("{b}{i}x{/b}y{/i}").plain_text == "xy");
    }

    #[test]
    fn tag_stops_at_the_next_open_brace() {
        let parsed = parse("{a {b}x{/b}");
        assert_eq!(parsed.plain_text, "{a x");
        assert!(parsed.runs.iter().find(|r| r.text == "x").unwrap().bold);
        assert!(parsed
            .diagnostics
            .iter()
            .any(|d| d.reason == "unmatched_brace"));
        assert!(!parsed.diagnostics.iter().any(|d| d.reason == "unknown_tag"));
    }
}
