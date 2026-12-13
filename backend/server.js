require('dotenv').config();
const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const helmet = require('helmet');
const http = require('http');
const crypto = require('crypto');
const path = require('path');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');

const { version } = require('./package.json');
const prisma = require('./src/prisma');
const logger = require('./src/lib/logger');
const { errorHandler } = require('./src/middleware/errorHandler');
const { apiLimiter } = require('./src/middleware/rateLimiter');
const notify = require('./src/lib/notify');
const subscribers = require('./src/lib/subscribers');
const scheduler = require('./src/lib/scheduler');

// ── Fail fast on insecure configuration ───────────────────────────────────────
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  const msg = 'JWT_SECRET must be set and at least 32 characters long';
  if (process.env.NODE_ENV === 'production') { logger.error(msg); process.exit(1); }
  logger.warn(`${msg} (allowed outside production)`);
}

const app = express();
const server = http.createServer(app);

const ALLOWED_ORIGINS = (process.env.FRONTEND_URL || 'http://localhost:5173').split(',').map((s) => s.trim());

// Behind nginx / a load balancer: trust the first proxy hop for req.ip and rate limiting.
app.set('trust proxy', Number(process.env.TRUST_PROXY ?? 1));
app.disable('x-powered-by');

// ── Request ID (propagated from the proxy if present) ─────────────────────────
app.use((req, res, next) => {
  const incoming = req.headers['x-request-id'];
  req.id = typeof incoming === 'string' && /^[\w-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();
  res.setHeader('X-Request-Id', req.id);
  res.setHeader('X-HaulSync-Version', version);
  next();
});

// ── Security headers ──────────────────────────────────────────────────────────
app.use(helmet());

// ── Socket.io ─────────────────────────────────────────────────────────────────
const io = new Server(server, {
  cors: { origin: ALLOWED_ORIGINS, methods: ['GET', 'POST'] },
});
app.set('io', io);
notify.attachIo(io);
subscribers.register(io);

// ── Core middleware ───────────────────────────────────────────────────────────
app.use(cors({ origin: ALLOWED_ORIGINS, credentials: true, exposedHeaders: ['X-Request-Id', 'Content-Disposition'] }));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
morgan.token('id', (req) => req.id);
app.use(morgan(
  process.env.NODE_ENV === 'production'
    ? ':remote-addr - :id ":method :url HTTP/:http-version" :status :res[content-length] :response-time ms'
    : 'dev',
  { skip: (req) => req.path === '/health' || req.path === '/ready' }
));

// ── Health checks ─────────────────────────────────────────────────────────────
// /health = liveness (process is up). /ready = readiness (DB reachable).
app.get('/health', (req, res) =>
  res.json({ status: 'ok', service: 'HaulSync API', version, uptime: Math.round(process.uptime()) })
);
app.get('/ready', async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ready', database: 'ok', version });
  } catch {
    res.status(503).json({ status: 'not_ready', database: 'unreachable', version });
  }
});

// OpenAPI spec for integrators
app.get('/api/openapi.json', (req, res) => res.sendFile(path.join(__dirname, 'openapi.json')));

// Global rate limit on all API routes
app.use('/api', apiLimiter);

// ── API Routes ────────────────────────────────────────────────────────────────
const routes = {
  auth: './src/routes/auth',
  users: './src/routes/users',
  companies: './src/routes/companies',
  rfq: './src/routes/rfq',
  shipments: './src/routes/shipments',
  fleet: './src/routes/fleet',
  drivers: './src/routes/drivers',
  invoices: './src/routes/invoices',
  analytics: './src/routes/analytics',
  goods: './src/routes/goods',
  routes: './src/routes/routes',
  reports: './src/routes/reports',
  // v1.4
  integrations: './src/routes/integrations',
  notifications: './src/routes/notifications',
  compliance: './src/routes/compliance',
  audit: './src/routes/audit',
  data: './src/routes/data',
  public: './src/routes/public',
};
const apiRouter = express.Router();
for (const [mount, file] of Object.entries(routes)) apiRouter.use(`/${mount}`, require(file));
apiRouter.use((req, res) => res.status(404).json({ message: 'Not found' }));

// /api/v1 is the stable, versioned prefix for integrations; /api stays for the SPA
// and backwards compatibility. Future breaking changes can ship as /api/v2.
app.use('/api/v1', apiRouter);
app.use('/api', apiRouter);

// NOTE: /uploads is NOT served as static — files are served via authenticated
// endpoint in shipments route to prevent unauthenticated access.

// ── Socket.io: require auth token ────────────────────────────────────────────
io.use((socket, next) => {
  const token = socket.handshake.auth?.token;
  if (!token) return next(new Error('unauthorized'));
  try {
    socket.data.user = jwt.verify(token, process.env.JWT_SECRET);
    return next();
  } catch {
    return next(new Error('unauthorized'));
  }
});

io.on('connection', (socket) => {
  // Personal room for notifications
  socket.join(`user_${socket.data.user.userId}`);

  socket.on('join_shipment', (shipmentId) => {
    if (typeof shipmentId === 'string' && shipmentId.length < 100) {
      socket.join(`shipment_${shipmentId}`);
    }
  });
  socket.on('leave_shipment', (shipmentId) => socket.leave(`shipment_${shipmentId}`));
});

// ── Error handler ─────────────────────────────────────────────────────────────
app.use(errorHandler);

const PORT = process.env.PORT || 5000;
if (require.main === module) {
  server.listen(PORT, () => {
    logger.info(`HaulSync API v${version} listening`, { port: Number(PORT) });
    scheduler.start();
  });

  // ── Graceful shutdown (Docker / Kubernetes send SIGTERM) ────────────────────
  const shutdown = (signal) => {
    logger.info('Shutting down', { signal });
    scheduler.stop();
    io.close();
    server.close(async () => {
      await prisma.$disconnect().catch(() => {});
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

module.exports = { app, io, server };
