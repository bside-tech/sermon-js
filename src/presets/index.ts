// Every preset, in one place. They only use `fetch` and Web Crypto (database presets take a
// client you provide), so this entry works on any runtime, and bundlers drop what you don't use.

export { generic } from "./generic";
export type { GenericHttpOptions } from "./generic";

// Platforms
export { crashReason, fly } from "./fly";
export type { FlyAppOptions } from "./fly";
export { clearGoogleTokens, gcp, googleServiceAccountToken, parseServiceAccount, signGoogleAssertion } from "./gcp";
export type { GcpInstanceOptions, GoogleServiceAccount } from "./gcp";
export { aws } from "./aws";
export type { AwsCredentialsOptions, AwsSmsOptions, BedrockOptions, S3BucketOptions } from "./aws";
export { neon } from "./neon";
export type { NeonProjectOptions } from "./neon";

// Databases
export { mongodb, postgres, redis } from "./databases";
export type { MongoPingOptions, PostgresPingOptions, RedisPingOptions } from "./databases";

// Providers
export {
  anthropic,
  attendee,
  axiom,
  azureTranslator,
  calCom,
  cambai,
  checkShareCode,
  cloudflareStream,
  deepgram,
  deepl,
  elevenlabs,
  emelia,
  exa,
  firebaseAuth,
  gemini,
  github,
  gladia,
  googleMaps,
  googleTranslate,
  mailersend,
  meilisearch,
  mux,
  nimble,
  oblio,
  openai,
  persona,
  pusher,
  resend,
  revolut,
  sendgrid,
  signPusherRequest,
  speechmatics,
  statuspage,
  stripe,
  tavily,
  thunderclap,
  upstashRedis,
  vercel,
} from "./providers";
export type {
  AnthropicOptions,
  AttendeeOptions,
  AxiomOptions,
  AzureTranslatorOptions,
  CalComOptions,
  CheckShareCodeOptions,
  CloudflareStreamOptions,
  DeepgramOptions,
  DeepLOptions,
  ElevenLabsOptions,
  EmeliaOptions,
  FirebaseAuthOptions,
  GitHubOptions,
  GoogleMapsOptions,
  GoogleTranslateOptions,
  MailerSendOptions,
  MeilisearchOptions,
  MuxOptions,
  OblioOptions,
  OpenAIOptions,
  PersonaOptions,
  PusherOptions,
  ResendOptions,
  RevolutOptions,
  SendGridOptions,
  SpeechmaticsOptions,
  StatuspageOptions,
  StripeOptions,
  TavilyOptions,
  ThunderclapOptions,
  UpstashRedisOptions,
  VercelAiGatewayOptions,
  VercelBlobOptions,
} from "./providers";
