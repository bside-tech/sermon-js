import { definePreset, type PresetOptions } from "../../config";
import type { CheckOutcome } from "../../types";
import { bearer, call } from "./shared";

export type SendGridOptions = PresetOptions & {
  secrets: { apiKey: string | undefined };
  /** "eu" for a subuser on SendGrid's EU data residency (api.eu.sendgrid.com). Default "global". */
  region?: "global" | "eu";
};

/**
 * SendGrid (Twilio). Reads the key's scopes, which any key may do.
 * - up: the key works and may send mail
 * - degraded: the key works but lacks the `mail.send` scope
 * - down: the API rejects the key or errors
 */
export const sendgrid = definePreset<SendGridOptions>()({
  kind: "sendgrid",
  requiredSecrets: ["apiKey"],
  derive: () => ({ name: "SendGrid", identity: "sendgrid", description: "Reads the API key's scopes" }),
  check: ({ options, secrets, http }) =>
    call(
      http,
      `https://${options.region === "eu" ? "api.eu" : "api"}.sendgrid.com/v3/scopes`,
      { headers: bearer(secrets.apiKey) },
      (res) => {
        const scopes = (res.json as { scopes?: string[] } | undefined)?.scopes;
        if (!Array.isArray(scopes) || scopes.includes("mail.send")) return undefined;
        return { status: "degraded", error: "The key can't send mail (no mail.send scope)" };
      }
    ),
});

export type CalComOptions = PresetOptions & {
  secrets: { apiKey: string | undefined };
};

/**
 * Cal.com. Reads the key's own profile (API v2 `/me`); no booking is read.
 * - up: the key works
 * - down: the API rejects the key or errors
 */
export const calCom = definePreset<CalComOptions>()({
  kind: "calcom",
  requiredSecrets: ["apiKey"],
  derive: () => ({ name: "Cal.com", identity: "calcom", description: "Reads the API key's own profile" }),
  check: ({ secrets, http }) =>
    call(http, "https://api.cal.com/v2/me", { headers: { ...bearer(secrets.apiKey), "cal-api-version": "2024-08-13" } }),
});

export type GoogleMapsOptions = PresetOptions & {
  /** A Maps Platform key with the Places API enabled */
  secrets: { apiKey: string | undefined };
};

/**
 * Google Maps Platform, Places API. Asks for a place without giving one: Google checks the key
 * and that the Places API is enabled for it, then refuses the request as incomplete
 * (`INVALID_REQUEST`) without looking anything up. Google doesn't bill requests it refuses.
 * - up: Google accepted the key
 * - degraded: over the query limit
 * - down: the key is invalid, restricted, or the Places API isn't enabled for it
 */
export const googleMaps = definePreset<GoogleMapsOptions>()({
  kind: "google.maps",
  requiredSecrets: ["apiKey"],
  derive: () => ({ name: "Google Maps", identity: "google.maps", description: "Places API: checks the key without a lookup" }),
  check: async ({ secrets, http }): Promise<CheckOutcome> => {
    const res = await http(`https://maps.googleapis.com/maps/api/place/details/json?key=${encodeURIComponent(secrets.apiKey)}`);
    if (!res.ok) return res.outcome;
    const { status, error_message: message } = (res.json as { status?: string; error_message?: string } | undefined) ?? {};
    if (status === "INVALID_REQUEST") return res.outcome;
    if (status === "OVER_QUERY_LIMIT" || status === "OVER_DAILY_LIMIT") {
      return { ...res.outcome, status: "degraded", error: message || status };
    }
    return { ...res.outcome, status: "down", error: status ? `${status}${message ? `: ${message}` : ""}` : "Not a Places API answer" };
  },
});

export type OblioOptions = PresetOptions & {
  /** The company's tax ID (CIF) as Oblio knows it: degraded when the account can't issue for it */
  cif?: string;
  /** `email` is the account's email (Oblio's client_id), `apiSecret` the API secret from its settings */
  secrets: { email: string | undefined; apiSecret: string | undefined };
};

type OblioCompany = { cif?: string; company?: string };

/**
 * Oblio (Romanian invoicing and e-Factura). Gets an access token, then lists the companies the
 * account can invoice for. Issues nothing.
 * - up: the credentials work (and the account has `cif`)
 * - degraded: the account doesn't have `cif`
 * - down: the credentials are rejected or the API errors
 *
 * Reports `metrics.companies`.
 */
export const oblio = definePreset<OblioOptions>()({
  kind: "oblio",
  requiredSecrets: ["email", "apiSecret"],
  derive: (options) => ({
    name: "Oblio",
    identity: options.cif ? `oblio:${options.cif}` : "oblio",
    description: "Gets a token and lists the companies",
  }),
  check: async ({ options, secrets, http }): Promise<CheckOutcome> => {
    const token = await http("https://www.oblio.eu/api/authorize/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: secrets.email, client_secret: secrets.apiSecret }).toString(),
    });
    const accessToken = (token.json as { access_token?: string } | undefined)?.access_token;
    if (!token.ok || !accessToken) {
      return token.ok ? { ...token.outcome, status: "down", error: "No access token in Oblio's answer" } : token.outcome;
    }
    return call(http, "https://www.oblio.eu/api/nomenclature/companies", { headers: bearer(accessToken) }, (res) => {
      const companies = (res.json as { data?: OblioCompany[] } | undefined)?.data ?? [];
      const metrics = { companies: companies.length };
      const wanted = options.cif?.replace(/^RO/i, "").trim();
      if (wanted && !companies.some((c) => c.cif?.replace(/^RO/i, "").trim() === wanted)) {
        return { status: "degraded", error: `The account can't invoice for CIF ${options.cif}`, metrics };
      }
      return { status: "up", metrics };
    });
  },
});
