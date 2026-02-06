const tickMs = Number(process.env.WORKER_TICK_MS ?? 5000);

const interval = setInterval(() => {
  // Placeholder for lightweight async processing.
  console.log('worker tick', new Date().toISOString());
}, tickMs);

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    clearInterval(interval);
    process.exit(0);
  });
}

console.log('local worker started');
