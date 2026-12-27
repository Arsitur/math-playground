use unicode_normalization::UnicodeNormalization;

const MAX_BASE_NAME_CHARS: usize = 72;
const BOARD_EXT: &str = ".board.json";

const WINDOWS_RESERVED: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

pub fn safe_id(id: &str) -> String {
    id.chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect()
}

fn is_windows_reserved(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or("");
    let upper = stem.to_ascii_uppercase();
    WINDOWS_RESERVED.contains(&upper.as_str())
}

fn trim_trailing_dots_and_space(s: &str) -> &str {
    s.trim_end_matches(|c: char| c == '.' || c.is_whitespace())
}

pub fn safe_board_base_name(name: &str) -> String {
    let nfc: String = name.nfc().collect();
    let cleaned: String = nfc
        .chars()
        .map(|c| match c {
            '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => ' ',
            c if (c as u32) < 32 => ' ',
            _ => c,
        })
        .collect();

    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let stripped = collapsed.trim_start_matches(|c: char| c == '.' || c.is_whitespace());
    let stripped = trim_trailing_dots_and_space(stripped);

    let truncated: String = stripped.chars().take(MAX_BASE_NAME_CHARS).collect();
    let trimmed = trim_trailing_dots_and_space(&truncated);

    if trimmed.is_empty() {
        return "Board".to_string();
    }

    if is_windows_reserved(trimmed) {
        let prefixed = format!("Board {trimmed}");
        let capped: String = prefixed.chars().take(MAX_BASE_NAME_CHARS).collect();
        return trim_trailing_dots_and_space(&capped).to_string();
    }

    trimmed.to_string()
}

pub fn disk_file_name(name: &str, id: &str) -> String {
    format!("{} [{}]{BOARD_EXT}", safe_board_base_name(name), safe_id(id))
}

pub fn matching_suffix(id: &str) -> String {
    format!("[{}]{BOARD_EXT}", safe_id(id))
}

pub fn validate_filename(name: &str) -> Result<(), String> {
    if name.is_empty()
        || name.contains("..")
        || name.contains('/')
        || name.contains('\\')
        || name.chars().any(|c| (c as u32) < 32 || matches!(c, ':' | '*' | '?' | '"' | '<' | '>' | '|'))
        || !name.ends_with(BOARD_EXT)
    {
        return Err("Invalid board filename.".to_string());
    }
    Ok(())
}

pub fn extract_board_id(filename: &str) -> Option<String> {
    let stripped = filename.strip_suffix("].board.json")?;
    let (_, id) = stripped.rsplit_once('[')?;
    if id.is_empty() || safe_id(id) != id {
        return None;
    }
    Some(id.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde::Deserialize;

    #[derive(Deserialize)]
    struct FixtureFile {
        cases: Vec<FixtureCase>,
    }

    #[derive(Deserialize)]
    struct FixtureCase {
        name: String,
        id: String,
        expected: String,
    }

    #[test]
    fn matches_shared_filename_vectors() {
        let raw = include_str!("../../tests/fixtures/filename-vectors.json");
        let fixture: FixtureFile =
            serde_json::from_str(raw).expect("filename-vectors.json must parse");
        assert!(!fixture.cases.is_empty());
        for case in fixture.cases {
            let actual = disk_file_name(&case.name, &case.id);
            assert_eq!(
                actual, case.expected,
                "mismatch for name={:?} id={:?}",
                case.name, case.id
            );
        }
    }

    #[test]
    fn validate_filename_rejects_traversal_and_invalid_chars() {
        assert!(validate_filename("My Board [abc-1].board.json").is_ok());
        assert!(validate_filename("").is_err());
        assert!(validate_filename("../evil [a].board.json").is_err());
        assert!(validate_filename("sub/file [a].board.json").is_err());
        assert!(validate_filename("sub\\file [a].board.json").is_err());
        assert!(validate_filename("evil:name [a].board.json").is_err());
        assert!(validate_filename("evil\0name [a].board.json").is_err());
        assert!(validate_filename("not-a-board.json").is_err());
    }

    #[test]
    fn extract_board_id_handles_valid_and_invalid() {
        assert_eq!(
            extract_board_id("My Notes [abc-123_XYZ].board.json").as_deref(),
            Some("abc-123_XYZ")
        );
        assert_eq!(
            extract_board_id("Title [bracket] [real_id].board.json").as_deref(),
            Some("real_id")
        );
        assert_eq!(extract_board_id("empty [].board.json"), None);
        assert_eq!(extract_board_id("bad [a/b].board.json"), None);
        assert_eq!(extract_board_id("notes.json"), None);
    }

    #[test]
    fn reserved_windows_name_stays_within_max_len() {
        let name = format!("CON.{}", "x".repeat(80));
        let out = safe_board_base_name(&name);
        assert!(out.starts_with("Board CON."));
        assert!(out.chars().count() <= MAX_BASE_NAME_CHARS);
    }
}
