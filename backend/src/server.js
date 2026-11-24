import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';

// env.js loads dotenv internally and validates all env vars on import.
// It MUST be the first local import so .env is loaded before any other
// module reads process.env.
import env from './config/env.js';
import { pingDatabase, closePool } from './config/db.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { success, error as sendError } from './utils/response.js';
import authRoutes from './routes/authRoutes.js';
import categoryRoutes from './routes/categoryRoutes.js';
import clientRoutes from './routes/clientRoutes.js';
import reminderRoutes from './routes/reminderRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import { startScheduler, stopScheduler } from './scheduler/cron.js';

const app = express();

// --------------- Security & Parsing Middleware ---------------
app.use(helmet());
app.use(cors({
  origin: env.CORS_ORIGIN,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// HTTP request logging (skip in test environment)
if (env.NODE_ENV !== 'test') {
  app.use(morgan('dev'));
}

// --------------- Health Check ---------------
app.get('/api/health', async (_req, res) => {
  const dbConnected = await pingDatabase();

  if (!dbConnected) {
    return sendError(res, 'Database unreachable', 503, 'DB_ERROR');
  }

  return success(res, {
    status: 'ok',
    db: 'connected',
    timestamp: new Date().toISOString(),
    service: 'notification-system-api',
  });
});

// --------------- Routes ---------------
app.use('/api/auth', authRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/clients', clientRoutes);

app.use('/api/reminders', reminderRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/admin', adminRoutes);

// --------------- 404 & Error Handlers ---------------
app.use(notFoundHandler);
app.use(errorHandler);

// --------------- Startup ---------------
export async function startServer() {
  // Verify DB connectivity before accepting requests
  const dbReady = await pingDatabase();
  if (!dbReady) {
    console.error('\n❌ Cannot connect to MySQL. Check your DB_HOST, DB_USER, DB_PASSWORD, and DB_NAME in .env\n');
    process.exit(1);
  }
  console.log('✅ MySQL connection pool verified');

  const server = app.listen(env.PORT, () => {
    console.log(`🚀 Server running on http://localhost:${env.PORT}`);
    console.log(`📡 Health check: http://localhost:${env.PORT}/api/health`);
    console.log(`🌍 Environment: ${env.NODE_ENV}`);
  });

  // Start background reminder scheduler
  if (env.NODE_ENV !== 'test') {
    startScheduler();
  }

  // --------------- Graceful Shutdown ---------------
  const shutdown = async (signal) => {
    console.log(`\n🛑 ${signal} received. Shutting down gracefully...`);
    await stopScheduler();
    server.close(async () => {
      await closePool();
      console.log('✅ MySQL pool closed. Goodbye.');
      process.exit(0);
    });

    // Force exit after 10s if graceful shutdown stalls
    setTimeout(() => {
      console.error('⚠️  Forced shutdown after timeout');
      process.exit(1);
    }, 10_000);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  return server;
}

if (process.env.NODE_ENV !== 'test') {
  startServer();
}

export default app;
