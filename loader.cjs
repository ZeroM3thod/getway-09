import('./server.mjs').catch((err) => {
  console.error('Failed to start server.mjs:', err);
  process.exit(1);
});
