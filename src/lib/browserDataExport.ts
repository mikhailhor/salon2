import { STORAGE_KEYS } from "./storage.ts";

export const APP_PREFERENCE_STORAGE_KEYS = ["salon-quality", "solene-cinematic"] as const;
export const EXCLUDED_AUTH_STORAGE_KEY = STORAGE_KEYS.auth;

// All declared application storage except authentication state and presentation
// preferences. The preferences are reported as intentional omissions, not data.
export const BROWSER_BACKUP_STORAGE_KEYS = Object.entries(STORAGE_KEYS)
  .filter(([name]) => name !== "auth")
  .map(([, key]) => key) as Array<(typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS]>;

export const EXCLUDED_PREFERENCE_STORAGE_KEYS = APP_PREFERENCE_STORAGE_KEYS;

const recognizedKeySet = new Set<string>([
  ...BROWSER_BACKUP_STORAGE_KEYS,
  EXCLUDED_AUTH_STORAGE_KEY,
  ...EXCLUDED_PREFERENCE_STORAGE_KEYS,
]);
const APP_VERSION = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env?.VITE_APP_VERSION ?? null;
const COMMIT_ID = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env?.VITE_COMMIT_SHA ?? null;

export interface StorageReader {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
}

export interface IndexedDbEnumerator {
  databases?: () => Promise<Array<{ name?: string }>>;
}

export interface BrowserDataEnvironment {
  localStorage: StorageReader;
  sessionStorage?: StorageReader;
  indexedDB?: IndexedDbEnumerator;
  subtle?: Pick<SubtleCrypto, "digest">;
  now?: () => Date;
}

export interface BrowserBackup {
  format: "salon2-browser-data-backup";
  schemaVersion: 1;
  metadata: {
    application: "salon2";
    exportedAt: string;
    applicationVersion: string | null;
    commitId: string | null;
    readOnly: true;
  };
  data: {
    localStorage: Record<string, string>;
  };
  inventory: {
    localStorage: {
      supportedKeys: string[];
      exportedKeys: string[];
      missingKeys: string[];
      excludedKeys: Array<{ key: string; present: boolean; reason: string }>;
      unresolvedKeys: Array<{ key: string; reason: string }>;
    };
    sessionStorage: {
      inspected: boolean;
      observedKeyNames: string[];
      excludedValuesReason: string;
    };
    indexedDB: {
      status: "not-present" | "enumerated" | "enumeration-unsupported" | "enumeration-failed";
      databaseNames: string[];
      excludedDataReason: string;
    };
    otherBrowserSources: Array<{ source: string; status: string; reason: string }>;
  };
  counts: {
    supportedStorageKeys: number;
    exportedStorageKeys: number;
    missingStorageKeys: number;
    excludedStorageKeys: number;
    unresolvedStorageKeys: number;
  };
  integrity: Record<string, {
    byteLength: number;
    topLevelArrayCount: number | null;
    sha256: string | null;
  }>;
  warnings: string[];
}

function enumerateKeys(storage: StorageReader): string[] {
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (key !== null) keys.push(key);
  }
  return keys;
}

function isNamespacedApplicationKey(key: string): boolean {
  return /^(salon[_-]|solene[_-])/i.test(key);
}

function utf8Length(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function topLevelArrayCount(raw: string): number | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.length : null;
  } catch {
    return null;
  }
}

async function sha256(raw: string, subtle?: Pick<SubtleCrypto, "digest">): Promise<string | null> {
  if (!subtle) return null;
  try {
    const result = await subtle.digest("SHA-256", new TextEncoder().encode(raw));
    return [...new Uint8Array(result)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  } catch {
    return null;
  }
}

/**
 * Collects a browser backup from storage readers only. It deliberately has no
 * write, delete, network, cookie, or import code paths. Values remain raw strings
 * so this phase does not parse, normalize, or rewrite legacy records.
 */
export async function buildBrowserDataBackup(environment: BrowserDataEnvironment): Promise<BrowserBackup> {
  const localKeys = enumerateKeys(environment.localStorage);
  const present = new Set(localKeys);
  const exported: Record<string, string> = {};
  const unresolvedKeys: BrowserBackup["inventory"]["localStorage"]["unresolvedKeys"] = [];
  const integrity: BrowserBackup["integrity"] = {};
  const warnings: string[] = [];

  for (const key of BROWSER_BACKUP_STORAGE_KEYS) {
    if (!present.has(key)) continue;
    try {
      const raw = environment.localStorage.getItem(key);
      if (raw === null) {
        unresolvedKeys.push({ key, reason: "The key disappeared or could not be read during export." });
        continue;
      }
      exported[key] = raw;
      integrity[key] = {
        byteLength: utf8Length(raw),
        topLevelArrayCount: topLevelArrayCount(raw),
        sha256: await sha256(raw, environment.subtle),
      };
      if (integrity[key].sha256 === null) warnings.push(`Integrity digest unavailable for ${key}; raw value is still included.`);
    } catch {
      unresolvedKeys.push({ key, reason: "The browser denied reading this known storage key; it was not exported." });
    }
  }

  const unknownAppKeys = localKeys.filter((key) => !recognizedKeySet.has(key) && isNamespacedApplicationKey(key));
  const otherUnknownKeys = localKeys.filter((key) => !recognizedKeySet.has(key) && !isNamespacedApplicationKey(key));
  for (const key of unknownAppKeys) {
    unresolvedKeys.push({ key, reason: "Application-like key is not mapped by the source audit; its value was not read or exported." });
  }
  for (const key of otherUnknownKeys) {
    unresolvedKeys.push({ key, reason: "Unrecognized same-origin key; ownership is unknown, so its value was not read or exported." });
  }

  const sessionKeys = environment.sessionStorage ? enumerateKeys(environment.sessionStorage) : [];
  const sessionInspected = Boolean(environment.sessionStorage);
  const excludedKeys = [
    {
      key: EXCLUDED_AUTH_STORAGE_KEY,
      present: present.has(EXCLUDED_AUTH_STORAGE_KEY),
      reason: "Legacy current-customer/auth snapshot may contain authentication state or sensitive customer fields. It is excluded; customer records in salon_customers_v2 remain included as raw values for a separately secured importer.",
    },
    ...EXCLUDED_PREFERENCE_STORAGE_KEYS.map((key) => ({
      key,
      present: present.has(key),
      reason: "Presentation preference is intentionally excluded from the data backup; its value was not read.",
    })),
  ];

  let indexedDbStatus: BrowserBackup["inventory"]["indexedDB"]["status"] = "not-present";
  let databaseNames: string[] = [];
  if (environment.indexedDB) {
    if (typeof environment.indexedDB.databases !== "function") {
      indexedDbStatus = "enumeration-unsupported";
      warnings.push("IndexedDB database enumeration is not available; IndexedDB content was not opened or exported.");
    } else {
      try {
        const databases = await environment.indexedDB.databases();
        databaseNames = databases.map((database) => database.name || "<unnamed>");
        indexedDbStatus = "enumerated";
        if (databaseNames.length) warnings.push("IndexedDB databases were found by name only. Their contents were not opened or exported because the source audit found no application IndexedDB schema.");
      } catch {
        indexedDbStatus = "enumeration-failed";
        warnings.push("IndexedDB enumeration failed; no database contents were opened or exported.");
      }
    }
  }

  if (sessionKeys.length) warnings.push("sessionStorage keys were found but not exported; the source audit found no app-owned sessionStorage data and these values may be temporary or authentication state.");
  if (unresolvedKeys.length) warnings.push("One or more storage sources could not be safely identified or read. See inventory.unresolvedKeys; their values were not included.");
  if (excludedKeys[0].present) warnings.push("Legacy auth storage was present and intentionally excluded. Review the inventory reason; customer records remain in the exported customer collection key.");
  if (excludedKeys.slice(1).some((item) => item.present)) warnings.push("One or more presentation preference keys were found and intentionally excluded from the data backup.");

  const missingKeys = BROWSER_BACKUP_STORAGE_KEYS.filter((key) => !present.has(key));
  return {
    format: "salon2-browser-data-backup",
    schemaVersion: 1,
    metadata: {
      application: "salon2",
      exportedAt: (environment.now ?? (() => new Date()))().toISOString(),
      applicationVersion: APP_VERSION,
      commitId: COMMIT_ID,
      readOnly: true,
    },
    data: { localStorage: exported },
    inventory: {
      localStorage: {
        supportedKeys: [...BROWSER_BACKUP_STORAGE_KEYS],
        exportedKeys: Object.keys(exported),
        missingKeys,
        excludedKeys,
        unresolvedKeys,
      },
      sessionStorage: {
        inspected: sessionInspected,
        observedKeyNames: sessionKeys,
        excludedValuesReason: "Values are not read or exported. No app sessionStorage use was found in the source audit; any observed keys need separate ownership review.",
      },
      indexedDB: {
        status: indexedDbStatus,
        databaseNames,
        excludedDataReason: "The source audit found no application IndexedDB use. Only database names may be enumerated; contents are never opened or exported in this feature.",
      },
      otherBrowserSources: [
        { source: "Cookies", status: "not-read", reason: "Cookies are not read; this includes HttpOnly admin sessions." },
        { source: "In-memory authentication state", status: "not-read", reason: "Admin CSRF/session state is not persistent browser business data and is not read." },
        { source: "Cache Storage / service worker", status: "not-used-by-app-source-audit", reason: "No application Cache Storage or service worker persistence was found in the source audit." },
      ],
    },
    counts: {
      supportedStorageKeys: BROWSER_BACKUP_STORAGE_KEYS.length,
      exportedStorageKeys: Object.keys(exported).length,
      missingStorageKeys: missingKeys.length,
      excludedStorageKeys: excludedKeys.length,
      unresolvedStorageKeys: unresolvedKeys.length,
    },
    integrity,
    warnings: [...new Set(warnings)],
  };
}

export interface LocalDownloadPort {
  createObjectURL(blob: Blob): string;
  clickDownload(url: string, filename: string): void;
  revokeObjectURL(url: string): void;
  defer(callback: () => void): void;
}

function browserDownloadPort(): LocalDownloadPort {
  return {
    createObjectURL: (blob) => URL.createObjectURL(blob),
    clickDownload: (url, filename) => {
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      anchor.hidden = true;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    },
    revokeObjectURL: (url) => URL.revokeObjectURL(url),
    defer: (callback) => window.setTimeout(callback, 0),
  };
}

export function downloadBrowserDataBackup(backup: BrowserBackup, port: LocalDownloadPort = browserDownloadPort()): string {
  const timestamp = backup.metadata.exportedAt.replace(/[:.]/g, "-");
  const filename = `salon2-browser-backup-${timestamp}.json`;
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json;charset=utf-8" });
  const objectUrl = port.createObjectURL(blob);
  port.clickDownload(objectUrl, filename);
  port.defer(() => port.revokeObjectURL(objectUrl));
  return filename;
}

export async function exportCurrentBrowserData(): Promise<{ backup: BrowserBackup; filename: string }> {
  if (typeof window === "undefined") throw new Error("Browser storage is available only in a browser.");
  const backup = await buildBrowserDataBackup({
    localStorage: window.localStorage,
    sessionStorage: window.sessionStorage,
    indexedDB: window.indexedDB,
    subtle: window.crypto?.subtle,
  });
  return { backup, filename: downloadBrowserDataBackup(backup) };
}
