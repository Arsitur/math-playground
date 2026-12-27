const SERVICE: &str = "dev.arsitur.math-playground";

/// Validates that a provider name is on the strict allowlist before touching the OS keychain.
pub fn validate_provider(provider: &str) -> Result<&str, String> {
    match provider {
        "openai" | "gemini" | "anthropic" | "local" => Ok(provider),
        _ => Err(format!("Unsupported AI provider: {provider}")),
    }
}

fn entry_for(provider: &str) -> Result<keyring::Entry, String> {
    let valid = validate_provider(provider)?;
    keyring::Entry::new(SERVICE, valid).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn secret_set(provider: String, value: String) -> Result<(), String> {
    let entry = entry_for(&provider)?;
    entry.set_password(&value).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn secret_get(provider: String) -> Result<Option<String>, String> {
    let entry = entry_for(&provider)?;
    match entry.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
pub fn secret_delete(provider: String) -> Result<(), String> {
    let entry = entry_for(&provider)?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
pub fn secret_has(provider: String) -> Result<bool, String> {
    let entry = entry_for(&provider)?;
    match entry.get_password() {
        Ok(_) => Ok(true),
        Err(keyring::Error::NoEntry) => Ok(false),
        Err(e) => Err(e.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::validate_provider;

    #[test]
    fn accepts_allowlisted_providers() {
        for p in ["openai", "gemini", "anthropic", "local"] {
            assert_eq!(validate_provider(p), Ok(p));
        }
    }

    #[test]
    fn rejects_unknown_providers() {
        for bad in ["", "none", "OpenAI", "azure", "../openai", "openai ", "foo"] {
            assert!(validate_provider(bad).is_err(), "expected error for {bad:?}");
        }
    }
}
