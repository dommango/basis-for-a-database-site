// Test doubles.
export function fakeLogger() {
  const lines = [];
  const push = (level) => (message, fields) => lines.push({ level, message, fields });
  return { lines, info: push('info'), warn: push('warn'), error: push('error') };
}

export function testConfig(overrides = {}) {
  return { NODE_ENV: 'test', PORT: 0, ...overrides };
}
