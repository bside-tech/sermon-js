---
"sermon-js": minor
---

New presets: `sendgrid`, `persona`, `checkShareCode`, `firebaseAuth`, `calCom`, `googleMaps`, `oblio` and `aws.sms` (SMS through Amazon SNS: sandbox status and monthly spend). `statuspage` takes `components` to follow only some components of a provider's page. The presets guide now opens with the list of services covered.

Presets and `custom()` take an `identity` option, to tell apart two services a preset would identify the same way (two Stripe accounts) without a duplicate-key warning.
