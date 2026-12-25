/**
 * Vite plugin: keep provider API keys out of the client env object.
 *
 * Vite copies every `VITE_*` variable into `config.env`. If any client
 * module reads `import.meta.env` as a whole object, Vite serializes that
 * entire object into the production bundle — including keys the app never
 * meant to ship. Deleting provider keys here means even a future
 * whole-object read cannot inline them.
 *
 * Server-side Edge Functions read GROQ_API_KEY / GEMINI_API_KEY /
 * ANTHROPIC_API_KEY (no VITE_ prefix) from Supabase secrets.
 */

const BLOCKED = /^VITE_.*API_KEY$/;

export function stripClientProviderSecrets() {
  return {
    name: 'strip-client-provider-secrets',
    configResolved(config) {
      if (!config?.env) return;
      for (const key of Object.keys(config.env)) {
        if (BLOCKED.test(key)) delete config.env[key];
      }
    },
  };
}
