/**
 * Which backend `npm run dev` starts. Demo mode is used when asked for, or when
 * NO Firebase credential is configured at all. Configured but broken credentials stay in
 * Firebase mode and fail visibly; there is never a fallback to demo data.
 */
export function chooseMode({ forceDemo = false, env = {}, dotenv = {} }) {
  const read = (name) => env[name] || dotenv[name] || '';
  if (read('NODE_ENV') === 'production') {
    throw new Error('NODE_ENV=production: "npm run dev" is for local development only.');
  }
  const configured = ['GOOGLE_APPLICATION_CREDENTIALS', 'FIREBASE_SERVICE_ACCOUNT'].some(read);
  const wanted = read('DEMO_MODE') === 'true';
  const demo = forceDemo || wanted || !configured;
  return {
    demo,
    reason: forceDemo
      ? 'requested with --demo'
      : wanted
      ? 'DEMO_MODE=true in backend/.env; remove it to use Firebase'
      : configured
        ? 'Firebase credentials are configured'
        : 'no Firebase credentials are configured',
    // The demo server always listens on 3000.
    port: demo ? 3000 : Number(read('PORT') || 3000),
  };
}
