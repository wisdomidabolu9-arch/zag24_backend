const need = (k) => { const v = process.env[k]; if (!v) { console.error(`Missing environment variable: ${k}`); process.exit(1); } return v; };
const env = process.env;
export const config = {
  mongo: need('MONGODB_URI'),
  secret: need('JWT_SECRET'),
  origins: need('FRONTEND_URL').split(',').map((s) => s.trim().replace(/\/+$/, '')),
  publicUrl: (env.PUBLIC_URL || '').replace(/\/+$/, ''),
  googleId: env.GOOGLE_CLIENT_ID || '158054116336-n14nvfmpql7g3qfldeon46flh6hcsop7.apps.googleusercontent.com',
  account: { bank: env.PAYMENT_BANK || 'Moniepoint MFB', accountName: env.PAYMENT_ACCOUNT_NAME || 'Wisdom Udoka Idabolu', accountNumber: env.PAYMENT_ACCOUNT_NUMBER || '9116080534' },
  adminEmail: env.ADMIN_EMAIL?.toLowerCase(), adminPassword: env.ADMIN_PASSWORD,
  prod: env.NODE_ENV === 'production',
  port: env.PORT || 4000,
};
if (config.secret.length < 32) { console.error('JWT_SECRET must be at least 32 characters'); process.exit(1); }
