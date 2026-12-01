import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '../..');

const testEnvPath = path.join(backendRoot, '.env.test');
const defaultEnvPath = path.join(backendRoot, '.env');

if (process.env.NODE_ENV === 'test') {
  if (fs.existsSync(testEnvPath)) {
    dotenv.config({ path: testEnvPath, override: true });
  } else {
    dotenv.config({ path: defaultEnvPath });
    // Isolate tests even if a teammate hasn't created .env.test yet
    if (
      process.env.DB_NAME &&
      !process.env.DB_NAME.endsWith('_test') &&
      !process.env.DB_NAME.endsWith('_test_db')
    ) {
      process.env.DB_NAME = `${process.env.DB_NAME}_test`;
    }
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
    delete process.env.SMS_GATEWAY_URL;
    delete process.env.SMS_API_KEY;
  }
} else {
  dotenv.config({ path: defaultEnvPath });
}

/**
 * Fail-fast environment variable validation.
 * If any required variable is missing or invalid, the process terminates
 * with a human-readable error before the server starts accepting requests.
 */

const envSchema = z.object({
  // Server
  PORT: z.coerce.number().int().positive().default(5000),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  FRONTEND_URL: z
    .string()
    .trim()
    .optional()
    .refine((val) => !val || /^https?:\/\/.+/.test(val), {
      message: 'FRONTEND_URL must be an http:// or https:// URL',
    }),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),

  // Database
  DB_HOST: z.string().min(1, 'DB_HOST is required'),
  DB_PORT: z.coerce.number().int().positive().default(3306),
  DB_USER: z.string().min(1, 'DB_USER is required'),
  DB_PASSWORD: z.string().default(''),
  DB_NAME: z.string().min(1, 'DB_NAME is required'),

  // Authentication
  JWT_SECRET: z.string().min(8, 'JWT_SECRET must be at least 8 characters'),

  // Web Push (VAPID) — Optional, defaults to console fallback
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().default('mailto:support@example.com'),

  // Email (SMTP) — Optional, defaults to console fallback
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  EMAIL_FROM: z.string().default('noreply@example.com'),

  // SMS Gateway — Optional, defaults to console fallback
  SMS_GATEWAY_URL: z.string().optional(),
  SMS_API_KEY: z.string().optional(),
  SMS_FROM: z.string().optional(),
});

/** @type {z.infer<typeof envSchema>} */
let env;

try {
  env = envSchema.parse(process.env);
} catch (err) {
  console.error('\n❌ Environment variable validation failed:\n');
  if (err instanceof z.ZodError) {
    for (const issue of err.issues) {
      console.error(`  • ${issue.path.join('.')}: ${issue.message}`);
    }
  } else {
    console.error(err);
  }
  console.error('\nPlease check your .env file and try again.\n');
  process.exit(1);
}

export default env;
