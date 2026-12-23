// Preloaded into the server boot.test.mjs starts (node --import): no fetch it makes leaves the process. Each stays out,
// keeping the process alive as a slow host would, until it is aborted or a minute is up.
globalThis.fetch = (url, { signal } = {}) => new Promise((_, no) => {
  const timer = setTimeout(no, 60_000, new Error('offline'));
  signal?.addEventListener('abort', () => { clearTimeout(timer); no(signal.reason); }, { once: true });
});
