// Import first: env is read once, when the first src module is loaded.
Object.assign(process.env, {
  NODE_ENV: 'test',
  RATE_LIMIT_MAX: '100000',
  WRITE_RATE_LIMIT_MAX: '100000',
});
