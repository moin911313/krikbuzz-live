import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

// On your laptop the settings come from the .env file in the project root.
// On the live server they are real environment variables and there is no file.
const envFile = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const schema = z.object({
  // The live host tells us which port to use through PORT. On a laptop, tools can
  // set PORT for the website instead, so API_PORT wins when it is present.
  PORT: z.coerce.number().int().positive().default(4000),
  API_PORT: z.coerce.number().int().positive().optional(),
  DATABASE_URL: z.string().min(1),
  DATABASE_CA: z.string().trim().transform((text) => text || undefined).optional(),
  JWT_SECRET: z.string().min(32),
  ADMIN_EMAIL: z.email().toLowerCase(),
  ADMIN_PASSWORD: z.string().min(8),
  // Optional: without it the app works, but with simple rules instead of AI.
  GEMINI_API_KEY: z.string().trim().transform((key) => key || undefined).optional(),
});

// If a setting is missing, stop now with a clear message instead of failing later.
const result = schema.safeParse(process.env);
if (!result.success) {
  const names = result.error.issues.map((issue) => issue.path.join('.')).join(', ');
  throw new Error(`Missing or wrong settings: ${names}. See .env.example`);
}

export const config = {
  port: result.data.API_PORT ?? result.data.PORT,
  databaseUrl: result.data.DATABASE_URL,
  databaseCa: result.data.DATABASE_CA,
  jwtSecret: result.data.JWT_SECRET,
  adminEmail: result.data.ADMIN_EMAIL,
  adminPassword: result.data.ADMIN_PASSWORD,
  geminiApiKey: result.data.GEMINI_API_KEY,
};
