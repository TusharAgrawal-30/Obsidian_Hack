import { z } from 'zod';

const text = z
  .string()
  .optional()
  .transform((v) => v?.trim() || undefined);

const environment = z.object({
  VERCEL: text,
  SUPABASE_URL: text.pipe(z.url().optional()),
  SUPABASE_SERVICE_ROLE_KEY: text,
  SIGNING_KEY_PEM: text,
  AUTH_SECRET: text,
});

const HOSTED_NEEDS = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SIGNING_KEY_PEM', 'AUTH_SECRET'] as const;

// Reasons the server must not start. Names only: values never appear in messages.
export function configProblems(source: Record<string, string | undefined>): string[] {
  const parsed = environment.safeParse(source);
  if (!parsed.success) return parsed.error.issues.map((i) => `${i.path.join('.')} is not a valid URL`);
  const env = parsed.data;
  if (env.VERCEL) return HOSTED_NEEDS.filter((name) => !env[name]).map((name) => `${name} is required on Vercel`);
  if (Boolean(env.SUPABASE_URL) !== Boolean(env.SUPABASE_SERVICE_ROLE_KEY)) {
    return ['Set both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, or neither'];
  }
  return [];
}
