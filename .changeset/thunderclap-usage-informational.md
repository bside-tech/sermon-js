---
"sermon-js": minor
---

Thunderclap: the Usage API no longer affects the status or the response time. They now come from the realtime server alone (`/health` and the client connection), so a slow dashboard API stops marking realtime as degraded. The Usage API's response time is reported as `metrics.usageApiMs`; when it fails, times out or rejects the key, the reason is reported as `metrics.usageApi` instead of turning the service down. Usage near the plan limit is still degraded.
