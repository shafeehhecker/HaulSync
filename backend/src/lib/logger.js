// Minimal structured logger — JSON lines in production (ingestible by Loki, ELK,
// CloudWatch, Datadog), human-readable lines in development. Zero dependencies.

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const minLevel = LEVELS[process.env.LOG_LEVEL] || (process.env.NODE_ENV === 'production' ? LEVELS.info : LEVELS.debug);
const json = process.env.NODE_ENV === 'production' || process.env.LOG_FORMAT === 'json';

function write(level, msg, meta = {}) {
  if (LEVELS[level] < minLevel) return;
  if (process.env.NODE_ENV === 'test' && !process.env.LOG_LEVEL) return;
  const entry = { ts: new Date().toISOString(), level, msg, service: 'haulsync-api', ...meta };
  const out = level === 'error' || level === 'warn' ? process.stderr : process.stdout;
  if (json) {
    out.write(JSON.stringify(entry) + '\n');
  } else {
    const extra = Object.keys(meta).length ? ' ' + JSON.stringify(meta) : '';
    out.write(`[${entry.ts}] ${level.toUpperCase().padEnd(5)} ${msg}${extra}\n`);
  }
}

module.exports = {
  debug: (m, meta) => write('debug', m, meta),
  info: (m, meta) => write('info', m, meta),
  warn: (m, meta) => write('warn', m, meta),
  error: (m, meta) => write('error', m, meta),
};
