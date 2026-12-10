import { definePreset, type PresetOptions } from "../../config";
import type { CheckOutcome } from "../../types";
import { bearer, call, quota } from "./shared";

export type PersonaOptions = PresetOptions & {
  secrets: { apiKey: string | undefined };
};

/**
 * Persona (identity verification). Reads the API key's permissions, which proves the key works
 * without reading any inquiry.
 * - up: the key works
 * - down: the API rejects the key or errors
 *
 * Reports `metrics.environment` (sandbox or production, from the key's prefix).
 */
export const persona = definePreset<PersonaOptions>()({
  kind: "persona",
  requiredSecrets: ["apiKey"],
  derive: () => ({ name: "Persona", identity: "persona", description: "Reads the API key's permissions" }),
  check: ({ secrets, http }) =>
    call(http, "https://withpersona.com/api/v1/api-keys/permissions", { headers: bearer(secrets.apiKey) }, () => {
      const environment = /^persona_(sandbox|production)_/.exec(secrets.apiKey)?.[1];
      return environment ? { status: "up", metrics: { environment } } : undefined;
    }),
});

export type CheckShareCodeOptions = PresetOptions & {
  secrets: { apiKey: string | undefined };
  track?: {
    /** Warn when this share of the month's included checks is used (default 90). `false` skips the usage call. */
    usage?: { warnAbovePct?: number } | false;
  };
};

type CscAccount = { mode?: string };
type CscUsage = { billable_count?: number; included?: number; period_end?: string; free_trial?: boolean };

/**
 * Check Share Code (UK right to work, right to rent and other gov.uk checks). Reads the key's
 * account and this month's usage, in parallel. Runs no check, so nothing counts against the
 * allowance.
 * - up: the key works
 * - degraded: `track.usage.warnAbovePct` of the month's included checks are used
 * - down: the API rejects the key or errors
 *
 * Reports `metrics.mode` (live or sandbox) and a `usage` bar: billable checks this period, with
 * the date it ends.
 */
export const checkShareCode = definePreset<CheckShareCodeOptions>()({
  kind: "checksharecode",
  requiredSecrets: ["apiKey"],
  derive: () => ({ name: "Check Share Code", identity: "checksharecode", description: "Reads the account and this month's checks" }),
  check: async ({ options, secrets, http }): Promise<CheckOutcome> => {
    const headers = { ...bearer(secrets.apiKey), accept: "application/json" };
    const usageOption = options.track?.usage;
    const [account, usage] = await Promise.all([
      http("https://api.checksharecode.co.uk/v1/account", { headers }),
      usageOption === false ? Promise.resolve(undefined) : http("https://api.checksharecode.co.uk/v1/usage", { headers }),
    ]);
    if (!account.ok) return account.outcome;
    const mode = (account.json as CscAccount | undefined)?.mode;
    const outcome: CheckOutcome = { ...account.outcome, metrics: mode ? { mode } : undefined };
    const used = usage?.ok ? (usage.json as CscUsage | undefined) : undefined;
    if (!used || typeof used.billable_count !== "number" || !used.included) return outcome;
    const resetsAt = used.period_end ? Date.parse(`${used.period_end}T00:00:00Z`) : NaN;
    const bar = quota({
      label: used.free_trial ? "Checks this period (free trial)" : "Checks this period",
      used: used.billable_count,
      limit: used.included,
      unit: "checks",
      resetsAt: Number.isNaN(resetsAt) ? undefined : resetsAt,
      warnAbovePct: (usageOption || undefined)?.warnAbovePct ?? 90,
      warning: "Monthly checks almost used up",
    });
    return { ...outcome, ...bar, latencyMs: outcome.latencyMs, httpStatus: outcome.httpStatus };
  },
});

export type FirebaseAuthOptions = PresetOptions & {
  /** The project's web API key: the public `apiKey` of the Firebase web config, not a secret */
  secrets: { apiKey: string | undefined };
};

/**
 * Firebase Authentication. Asks Identity Toolkit which sign-in methods an address nobody uses
 * has (`accounts:createAuthUri`), with the project's public web API key: it proves the key, the
 * project and the Auth service answer, creates nothing and needs no service account.
 * - up: Identity Toolkit answers
 * - down: the key is rejected (deleted, restricted to other APIs or referrers) or the API errors
 */
export const firebaseAuth = definePreset<FirebaseAuthOptions>()({
  kind: "firebase.auth",
  requiredSecrets: ["apiKey"],
  derive: () => ({ name: "Firebase Auth", identity: "firebase.auth", description: "Asks Identity Toolkit how an unused address signs in" }),
  check: ({ secrets, http }) =>
    call(http, "https://identitytoolkit.googleapis.com/v1/accounts:createAuthUri", {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": secrets.apiKey },
      body: JSON.stringify({ identifier: "status-check@example.com", continueUri: "http://localhost" }),
    }),
});
