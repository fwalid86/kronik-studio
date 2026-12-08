/**
 * Pool kunci API dengan rotasi otomatis.
 *
 * Mendukung penyimpanan banyak kunci API per provider. Kunci dapat diberikan
 * sebagai daftar yang dipisahkan koma/spasi/baris baru pada satu variabel
 * lingkungan (mis. GEMINI_API_KEY="key1,key2,key3") atau melalui variabel
 * bernomor (mis. GEMINI_API_KEY_2, GEMINI_API_KEY_3, ...).
 *
 * Saat satu kunci terkena limit (HTTP 429 / quota / rate limit), pemanggil
 * dapat mencoba kunci berikutnya secara otomatis.
 */

const INVALID_PLACEHOLDERS = new Set(['MY_GEMINI_API_KEY', '']);

export function getApiKeys(envName: string): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();

  const add = (raw: string | undefined) => {
    if (!raw) return;
    for (const part of raw.split(/[\s,;]+/)) {
      const value = part.trim();
      if (!value || INVALID_PLACEHOLDERS.has(value) || seen.has(value)) continue;
      seen.add(value);
      keys.push(value);
    }
  };

  add(process.env[envName]);

  let i = 2;
  while (process.env[`${envName}_${i}`]) {
    add(process.env[`${envName}_${i}`]);
    i += 1;
    if (i > 50) break;
  }

  return keys;
}

export function hasApiKey(envName: string): boolean {
  return getApiKeys(envName).length > 0;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isTransientServerError(error: unknown): boolean {
  const status =
    (error as { status?: number; code?: number })?.status ??
    (error as { code?: number })?.code;
  if (status === 502 || status === 503 || status === 504) return true;
  const message =
    error instanceof Error
      ? `${error.message} ${(error as { status?: unknown }).status ?? ''}`
      : String(error);
  const lowered = message.toLowerCase();
  if (/\b(502|503|504)\b/.test(message)) return true;
  if (lowered.includes('service unavailable')) return true;
  if (lowered.includes('unavailable')) return true;
  if (lowered.includes('high demand')) return true;
  if (lowered.includes('overloaded')) return true;
  if (lowered.includes('temporarily')) return true;
  if (
    lowered.includes('econnreset') ||
    lowered.includes('etimedout') ||
    lowered.includes('timed out') ||
    lowered.includes('timeout') ||
    lowered.includes('batas waktu') ||
    lowered.includes('aborted')
  ) {
    return true;
  }
  return false;
}

export function isRateLimitError(error: unknown): boolean {
  if (isTransientServerError(error)) return true;
  const message =
    error instanceof Error
      ? `${error.message} ${(error as { status?: unknown }).status ?? ''}`
      : String(error);
  const lowered = message.toLowerCase();
  if (/\b429\b/.test(message)) return true;
  if (lowered.includes('rate limit')) return true;
  if (lowered.includes('quota')) return true;
  if (lowered.includes('resource exhausted') || lowered.includes('resource_exhausted')) return true;
  if (lowered.includes('too many requests')) return true;
  const status = (error as { status?: number; code?: number })?.status ?? (error as { code?: number })?.code;
  if (status === 429) return true;
  return false;
}

// Round-robin start index per env name so load spreads across keys.
const startIndex = new Map<string, number>();

export function getRotatedKeys(envName: string): string[] {
  const keys = getApiKeys(envName);
  if (keys.length === 0) return keys;
  const start = startIndex.get(envName) ?? 0;
  const ordered = keys.slice(start).concat(keys.slice(0, start));
  // advance start for next call (best-effort round robin)
  startIndex.set(envName, (start + 1) % keys.length);
  return ordered;
}

/**
 * Jalankan fn(key) dengan mencoba kunci secara berurutan. Jika terjadi error
 * limit (429/quota) atau lonjakan sementara (503/high demand), coba kunci
 * berikutnya (dan lakukan backoff singkat pada error 503). Error non-limit
 * dilempar langsung.
 */
export async function withKeyRotation<T>(
  envName: string,
  fn: (key: string) => Promise<T>,
  onStatus?: (message: string) => void
): Promise<T> {
  const keys = getRotatedKeys(envName);
  if (keys.length === 0) {
    throw new Error(`Tidak ada kunci API untuk ${envName}.`);
  }

  // Jika hanya ada 1 kunci dan terjadi error sementara (mis. 503), izinkan 1 retry dengan backoff.
  const attempts = keys.length === 1 ? [keys[0], keys[0]] : keys;

  let lastError: unknown;
  let transientCount = 0;
  for (let i = 0; i < attempts.length; i += 1) {
    const key = attempts[i];
    onStatus?.(`Mencoba kunci API ${i + 1}/${attempts.length}...`);
    try {
      const result = await fn(key);
      if (i > 0) onStatus?.(`Percobaan ${i + 1} berhasil digunakan.`);
      return result;
    } catch (error) {
      lastError = error;
      const transient = isTransientServerError(error);
      const retryable = transient || isRateLimitError(error);
      if (!retryable) {
        onStatus?.(`Kunci API ${i + 1} gagal: ${error instanceof Error ? error.message : String(error)}`);
        throw error;
      }
      // Untuk 429 pada 1 kunci, tidak perlu retry kunci yang sama berulang kali.
      if (keys.length === 1 && !transient) {
        throw error;
      }
      if (transient) {
        transientCount += 1;
        // 503/high-demand/timeout adalah kondisi model/server: setelah 2 kali gagal,
        // langsung hentikan rotasi kunci agar pemanggil bisa fallback ke model lain.
        if (transientCount >= 2) {
          throw error;
        }
      }
      if (i < attempts.length - 1) {
        if (transient) {
          const baseDelay = 550;
          const jitter = Math.floor(Math.random() * 200);
          onStatus?.(
            `Server sibuk (503), menunggu sebentar sebelum percobaan ${i + 2}/${attempts.length}...`
          );
          await sleep(baseDelay + jitter);
        } else {
          onStatus?.(
            `Kunci API ${i + 1} terkena limit, mencoba kunci berikutnya (${i + 2}/${attempts.length})...`
          );
        }
      }
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error(String(lastError));
}
