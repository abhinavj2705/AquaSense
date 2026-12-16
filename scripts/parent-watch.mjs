// Preloaded into both services (and their children) by dev.mjs. If the launcher
// is killed without a chance to clean up, they exit instead of holding ports.
const launcher = Number(process.env.AQUAGUARD_DEV_PID);
if (launcher) {
  setInterval(() => {
    try {
      process.kill(launcher, 0);
    } catch {
      process.exit(0);
    }
  }, 1000).unref();
}
