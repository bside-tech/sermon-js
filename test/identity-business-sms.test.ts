import { describe, expect, it } from "vitest";
import { aws, calCom, checkShareCode, firebaseAuth, googleMaps, oblio, persona, sendgrid, statuspage } from "../src/presets";
import { mockFetch, runCheck, type MockRoute } from "../src/testing";
import type { ServiceDefinition } from "../src";

const run = async (service: ServiceDefinition, routes: MockRoute[]) => {
  const fetch = mockFetch(routes);
  return { result: await runCheck(service, { fetch }), fetch };
};

describe("single-call presets", () => {
  const cases: Array<{ name: string; service: ServiceDefinition; url: string; method?: string; header: [string, string] }> = [
    { name: "Persona", service: persona({ secrets: { apiKey: "persona_sandbox_key-123456" } }), url: "https://withpersona.com/api/v1/api-keys/permissions", header: ["authorization", "Bearer persona_sandbox_key-123456"] },
    { name: "SendGrid", service: sendgrid({ secrets: { apiKey: "SG.key-123456" } }), url: "https://api.sendgrid.com/v3/scopes", header: ["authorization", "Bearer SG.key-123456"] },
    { name: "Cal.com", service: calCom({ secrets: { apiKey: "cal_live_key-123456" } }), url: "https://api.cal.com/v2/me", header: ["authorization", "Bearer cal_live_key-123456"] },
    { name: "Firebase Auth", service: firebaseAuth({ secrets: { apiKey: "AIza-key-123456" } }), url: "https://identitytoolkit.googleapis.com/v1/accounts:createAuthUri", method: "POST", header: ["x-goog-api-key", "AIza-key-123456"] },
  ];

  for (const c of cases) {
    it(`${c.name}: up when the API answers, down when it rejects the key`, async () => {
      expect(c.service.name).toBe(c.name);
      const up = await run(c.service, [{ url: new URL(c.url).host, body: { scopes: ["mail.send"] } }]);
      expect(up.result).toMatchObject({ status: "up", httpStatus: 200 });
      expect(up.fetch.calls[0]).toMatchObject({ url: c.url, method: c.method ?? "GET" });
      expect(up.fetch.calls[0]?.headers[c.header[0]]).toBe(c.header[1]);

      const down = await run(c.service, [{ url: new URL(c.url).host, status: 401, body: { error: "bad key-123456" } }]);
      expect(down.result.status).toBe("down");
      expect(down.result.error).not.toContain("123456");
    });
  }

  it("Persona reports the key's environment", async () => {
    const { result } = await run(persona({ secrets: { apiKey: "persona_production_abc" } }), [{ url: "withpersona.com", body: {} }]);
    expect(result.metrics).toEqual({ environment: "production" });
  });

  it("SendGrid is degraded when the key can't send mail, and can use the EU API", async () => {
    const { result } = await run(sendgrid({ secrets: { apiKey: "k" } }), [{ url: "sendgrid.com", body: { scopes: ["stats.read"] } }]);
    expect(result).toMatchObject({ status: "degraded", error: expect.stringContaining("mail.send") });
    const eu = await run(sendgrid({ region: "eu", secrets: { apiKey: "k" } }), [{ url: "api.eu.sendgrid.com", body: { scopes: ["mail.send"] } }]);
    expect(eu.result.status).toBe("up");
  });

  it("Cal.com pins the API version", async () => {
    const { fetch } = await run(calCom({ secrets: { apiKey: "k" } }), [{ url: "api.cal.com" }]);
    expect(fetch.calls[0]?.headers["cal-api-version"]).toBeTruthy();
  });
});

describe("googleMaps", () => {
  const service = googleMaps({ secrets: { apiKey: "AIza-key-123456" } });

  it("is up when Google accepts the key and refuses the empty request", async () => {
    const { result, fetch } = await run(service, [{ url: "maps.googleapis.com", body: { status: "INVALID_REQUEST" } }]);
    expect(result.status).toBe("up");
    expect(fetch.calls[0]?.url).toBe("https://maps.googleapis.com/maps/api/place/details/json?key=AIza-key-123456");
  });

  it("is down when the key is refused, degraded over the limit", async () => {
    const denied = await run(service, [{ url: "maps", body: { status: "REQUEST_DENIED", error_message: "The provided API key is invalid." } }]);
    expect(denied.result).toMatchObject({ status: "down", error: "REQUEST_DENIED: The provided API key is invalid." });
    expect((await run(service, [{ url: "maps", body: { status: "OVER_QUERY_LIMIT" } }])).result.status).toBe("degraded");
    expect((await run(service, [{ url: "maps", body: "<html>" }])).result.status).toBe("down");
  });
});

describe("checkShareCode", () => {
  const service = (track?: Parameters<typeof checkShareCode>[0]["track"]) => checkShareCode({ secrets: { apiKey: "rtw_live_key" }, track });
  const account: MockRoute = { url: "/v1/account", body: { mode: "live" } };

  it("reports the mode and the month's checks", async () => {
    const { result } = await run(service(), [account, { url: "/v1/usage", body: { billable_count: 3, included: 10, period_end: "2026-12-28" } }]);
    expect(result).toMatchObject({
      status: "up",
      httpStatus: 200,
      metrics: { mode: "live" },
      usage: [{ used: 3, limit: 10, unit: "checks", resetsAt: Date.parse("2026-12-28T00:00:00Z") }],
    });
  });

  it("is degraded near the allowance, with a configurable threshold", async () => {
    const routes: MockRoute[] = [account, { url: "/v1/usage", body: { billable_count: 9, included: 10 } }];
    expect((await run(service(), routes)).result.status).toBe("degraded");
    expect((await run(service({ usage: { warnAbovePct: 95 } }), routes)).result.status).toBe("up");
  });

  it("stays up when usage can't be read, can skip it, and is down when the key is refused", async () => {
    expect((await run(service(), [account, { url: "/v1/usage", status: 403 }])).result.status).toBe("up");
    const skipped = await run(service({ usage: false }), [account]);
    expect(skipped.fetch.calls).toHaveLength(1);
    expect((await run(service(), [{ url: "/v1/", status: 401 }])).result.status).toBe("down");
  });
});

describe("oblio", () => {
  const service = (cif?: string) => oblio({ cif, secrets: { email: "me@example.com", apiSecret: "secret-123456" } });
  const token: MockRoute = { url: "/authorize/token", method: "POST", body: { access_token: "tok" } };
  const companies: MockRoute = { url: "/nomenclature/companies", body: { data: [{ cif: "RO123", company: "Example SRL" }] } };

  it("gets a token, then lists the companies", async () => {
    const { result, fetch } = await run(service("123"), [token, companies]);
    expect(result).toMatchObject({ status: "up", metrics: { companies: 1 } });
    expect(fetch.calls[0]?.body).toBe("client_id=me%40example.com&client_secret=secret-123456");
    expect(fetch.calls[1]?.headers.authorization).toBe("Bearer tok");
  });

  it("is degraded when the account can't invoice for the CIF, down when the credentials are refused", async () => {
    expect((await run(service("RO999"), [token, companies])).result.status).toBe("degraded");
    const refused = await run(service(), [{ url: "/authorize/token", status: 401, body: { statusMessage: "bad secret-123456" } }]);
    expect(refused.result.status).toBe("down");
    expect(refused.result.error).not.toContain("123456");
    expect(refused.fetch.calls).toHaveLength(1);
  });
});

describe("aws.sms", () => {
  const secrets = { accessKeyId: "AKIAEXAMPLE", secretAccessKey: "secret" };
  const xml = (inner: string) => `<?xml version="1.0"?><Response><Result>${inner}</Result></Response>`;
  /** Answers by the query API action in the body */
  const fakeAws = (answers: Record<string, { status?: number; body: string }>) => {
    const calls: string[] = [];
    const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const action = new URLSearchParams(String(init?.body)).get("Action") ?? "";
      calls.push(`${String(input)} ${action}`);
      const answer = answers[action] ?? { status: 403, body: xml("<Error><Code>AccessDenied</Code></Error>") };
      return new Response(answer.body, { status: answer.status ?? 200, headers: { "content-type": "text/xml" } });
    }) as typeof globalThis.fetch;
    return { fetch, calls };
  };
  const out = { GetSMSSandboxAccountStatus: { body: xml("<IsInSandbox>false</IsInSandbox>") } };
  const spend = {
    GetSMSAttributes: { body: xml("<attributes><entry><key>MonthlySpendLimit</key><value>150</value></entry></attributes>") },
    GetMetricStatistics: { body: xml("<Datapoints><member><Maximum>1.2</Maximum></member><member><Maximum>1.93</Maximum></member></Datapoints>") },
  };
  const now = Date.parse("2026-12-10T12:00:00Z");

  it("is up out of the sandbox and reports this month's spend against the limit", async () => {
    const { fetch, calls } = fakeAws({ ...out, ...spend });
    const result = await runCheck(aws.sms({ region: "eu-west-1", secrets }), { fetch, now: () => now });
    expect(result).toMatchObject({ status: "up", usage: [{ used: 1.93, limit: 150, unit: "USD", resetsAt: Date.parse("2027-01-01T00:00:00Z") }] });
    expect(calls).toContain("https://sns.eu-west-1.amazonaws.com/ GetSMSSandboxAccountStatus");
    expect(calls).toContain("https://monitoring.eu-west-1.amazonaws.com/ GetMetricStatistics");
  });

  it("is degraded in the sandbox or near the limit", async () => {
    const sandbox = fakeAws({ GetSMSSandboxAccountStatus: { body: xml("<IsInSandbox>true</IsInSandbox>") } });
    expect((await runCheck(aws.sms({ secrets }), { fetch: sandbox.fetch, now: () => now })).status).toBe("degraded");
    const high = fakeAws({ ...out, ...spend, GetMetricStatistics: { body: xml("<Maximum>140</Maximum>") } });
    expect(await runCheck(aws.sms({ secrets }), { fetch: high.fetch, now: () => now })).toMatchObject({ status: "degraded", error: expect.stringContaining("spend") });
  });

  it("leaves the spend out when the key may not read it, and can skip it", async () => {
    const denied = fakeAws(out);
    const result = await runCheck(aws.sms({ secrets }), { fetch: denied.fetch, now: () => now });
    expect(result.status).toBe("up");
    expect(result.usage).toBeUndefined();
    const skipped = fakeAws(out);
    await runCheck(aws.sms({ secrets, track: { spend: false } }), { fetch: skipped.fetch, now: () => now });
    expect(skipped.calls).toHaveLength(1);
  });

  it("is down when the credentials are refused", async () => {
    const { fetch } = fakeAws({});
    expect((await runCheck(aws.sms({ secrets }), { fetch, now: () => now })).status).toBe("down");
  });
});

describe("statuspage components", () => {
  const service = statuspage({ url: "https://status.twilio.com/", components: ["MAIL SENDING US", "Mail sending EU"] });
  const page = (us: string, eu?: string) => ({
    url: "/api/v2/components.json",
    body: { components: [{ name: "MAIL SENDING US", status: us }, ...(eu ? [{ name: "MAIL SENDING EU", status: eu }] : []), { name: "SMS", status: "major_outage" }] },
  });

  it("follows only the listed components, one row each", async () => {
    const { result, fetch } = await run(service, [page("operational", "operational")]);
    expect(fetch.calls[0]?.url).toBe("https://status.twilio.com/api/v2/components.json");
    expect(result).toMatchObject({ status: "up", instances: [{ key: "MAIL SENDING US", status: "up" }, { key: "Mail sending EU", status: "up" }] });
  });

  it("maps component states, and flags one the page no longer lists", async () => {
    expect((await run(service, [page("partial_outage", "operational")])).result.status).toBe("degraded");
    expect((await run(service, [page("major_outage", "major_outage")])).result.status).toBe("down");
    const missing = await run(service, [page("operational")]);
    expect(missing.result.status).toBe("degraded");
    expect(missing.result.instances?.[1]).toMatchObject({ status: "degraded", error: expect.stringContaining("No longer listed") });
  });
});
