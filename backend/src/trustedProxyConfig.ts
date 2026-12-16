import { isIP } from "node:net";
import proxyAddr from "@fastify/proxy-addr";

const INVALID_CONFIGURATION_MESSAGE =
  "TRUSTED_PROXY_CIDRS must be a comma-separated list of valid IP addresses or CIDR ranges";

/** Validate explicit proxy addresses using Fastify's own proxy-address parser. */
export function validateTrustedProxyCidrs(values: readonly string[]): string[] {
  if (!Array.isArray(values)) throw new Error(INVALID_CONFIGURATION_MESSAGE);

  const normalized = values.map((value) => {
    if (typeof value !== "string" || value.length === 0 || value !== value.trim()) {
      throw new Error(INVALID_CONFIGURATION_MESSAGE);
    }

    const parts = value.split("/");
    if (parts.length > 2) throw new Error(INVALID_CONFIGURATION_MESSAGE);
    const family = isIP(parts[0]);
    if (family === 0) throw new Error(INVALID_CONFIGURATION_MESSAGE);

    if (parts.length === 2) {
      if (!/^\d+$/.test(parts[1])) throw new Error(INVALID_CONFIGURATION_MESSAGE);
      const prefix = Number(parts[1]);
      if (!Number.isInteger(prefix) || prefix < 0 || prefix > (family === 4 ? 32 : 128)) {
        throw new Error(INVALID_CONFIGURATION_MESSAGE);
      }
    }

    // This also verifies that Fastify's parser accepts the exact notation we will pass on.
    try {
      proxyAddr.compile([value]);
    } catch {
      throw new Error(INVALID_CONFIGURATION_MESSAGE);
    }
    return value;
  });

  return [...new Set(normalized)];
}

/** Parse TRUSTED_PROXY_CIDRS; unset/blank means no trusted proxies. */
export function parseTrustedProxyCidrs(value: string | undefined): string[] {
  if (value === undefined || value.trim() === "") return [];
  const entries = value.split(",").map((entry) => entry.trim());
  if (entries.some((entry) => entry.length === 0)) throw new Error(INVALID_CONFIGURATION_MESSAGE);
  return validateTrustedProxyCidrs(entries);
}
