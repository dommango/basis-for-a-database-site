// One-line structured logging.
function emit(stream, level, message, fields) {
  const parts = [`[${level}]`, message];
  for (const [k, v] of Object.entries(fields || {})) parts.push(`${k}=${JSON.stringify(v)}`);
  stream(parts.join(' '));
}

export const logger = {
  info: (message, fields) => emit(console.log, 'info', message, fields),
  warn: (message, fields) => emit(console.warn, 'warn', message, fields),
  error: (message, fields) => emit(console.error, 'error', message, fields),
};
