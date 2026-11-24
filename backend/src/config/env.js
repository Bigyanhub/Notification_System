import dotenv from 'dotenv';
import { z } from 'zod';

// Load .env as early as possible — this module is the first to read process.env.
// In ES modules, static imports are hoisted above module-level code, so dotenv
// must be called HERE (inside the first module that needs env vars), not in server.js.
dotenv.config();

/**
 * Fail-fast environment variable validation.
 * If any required variable is missing or invalid, the process terminates
 * with a human-readable error before the server starts accepting requests.
 */

const envSchema = z.object({
  // Server
  PORT: z.coerce.number().int().positive().default(5000),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),

  // Database
  DB_HOST: z.string().min(1, 'DB_HOST is required'),
  DB_PORT: z.coerce.number().int().positive().default(3306),
  DB_USER: z.string().min(1, 'DB_USER is required'),
  DB_PASSWORD: z.string().default(''),
  DB_NAME: z.string().min(1, 'DB_NAME is required'),

  // Authentication
  JWT_SECRET: z.string().min(8, 'JWT_SECRET must be at least 8 characters'),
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
