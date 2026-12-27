import { isTauriApp } from '../board/autosave';

export type AiProviderId = 'none' | 'local' | 'openai' | 'gemini' | 'anthropic';

type SecretProvider = Exclude<AiProviderId, 'none'>;

/** Strictly in-memory tab storage — API keys are NEVER written to localStorage or sessionStorage. */
const sessionKeys = new Map<string, string>();

const isSecretProvider = (provider: string): provider is SecretProvider =>
  provider === 'local' ||
  provider === 'openai' ||
  provider === 'gemini' ||
  provider === 'anthropic';

async function invokeSecret<T>(command: string, args: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(command, args);
}

/** Reads the API key for `provider` from the OS keychain (desktop) or tab-only memory. */
export async function getApiKey(provider: AiProviderId): Promise<string | null> {
  if (!isSecretProvider(provider)) return null;
  if (isTauriApp()) {
    try {
      const stored = await invokeSecret<string | null>('secret_get', { provider });
      if (stored !== null && stored !== undefined) return stored;
    } catch {
      // Fall back to tab-only memory if the OS keychain is unavailable.
    }
  }
  return sessionKeys.get(provider) ?? null;
}

/** Stores an API key in the OS keychain (desktop) with in-memory fallback, or tab-only memory on web. */
export async function setApiKey(provider: AiProviderId, value: string): Promise<'keychain' | 'memory'> {
  if (!isSecretProvider(provider)) {
    throw new Error(`Provider "${provider}" does not accept an API key.`);
  }
  const clean = value.trim();
  if (!clean) {
    await clearApiKey(provider);
    return isTauriApp() ? 'keychain' : 'memory';
  }
  if (isTauriApp()) {
    try {
      await invokeSecret<void>('secret_set', { provider, value: clean });
      sessionKeys.delete(provider);
      return 'keychain';
    } catch {
      sessionKeys.set(provider, clean);
      return 'memory';
    }
  }
  sessionKeys.set(provider, clean);
  return 'memory';
}

/** Deletes the API key for `provider` from both OS keychain (desktop) and tab-only memory. */
export async function clearApiKey(provider: AiProviderId): Promise<void> {
  if (!isSecretProvider(provider)) return;
  sessionKeys.delete(provider);
  if (isTauriApp()) {
    try {
      await invokeSecret<void>('secret_delete', { provider });
    } catch {
      // Ignore keychain errors on delete.
    }
  }
}

/** Reports whether an API key is currently stored for `provider`. */
export async function hasApiKey(provider: AiProviderId): Promise<boolean> {
  if (!isSecretProvider(provider)) return false;
  if (isTauriApp()) {
    try {
      const exists = await invokeSecret<boolean>('secret_has', { provider });
      if (exists) return true;
    } catch {
      // Fall back to tab-only memory check.
    }
  }
  return sessionKeys.has(provider);
}
