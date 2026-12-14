import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { config } from './config.js';
import { User, Payment } from './models.js';
import { authRouter } from './auth.js';
import { api } from './routes.js';

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => { res.set('X-Content-Type-Options', 'nosniff'); next(); });
app.get('/health', (req, res) => res.json({ ok: true }));
app.use(cors({ origin: config.origins, credentials: true }));
// CSRF protection: browsers send Origin on writes, so reject sites we don't know.
app.use((req, res, next) => (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || !req.get('origin') || config.origins.includes(req.get('origin')) ? next() : res.status(403).json({ message: 'Origin not allowed.' })));
app.use(express.json({ limit: '100kb' }), cookieParser());
app.use((req, res, next) => { req.body ??= {}; next(); });
app.use('/auth', authRouter);
app.use(api);
app.use((req, res) => res.status(404).json({ message: 'Not found.' }));
app.use((err, req, res, next) => {
  let status = err.status || 500, message = err.message;
  if (err.name === 'ValidationError' || err.name === 'CastError') { status = 400; message = 'Check the details you entered.'; }
  else if (err.name === 'MulterError') { status = 400; message = 'Use a JPG, PNG or WebP under 1MB.'; }
  else if (err.code === 11000) { status = 409; message = 'That has already been submitted.'; }
  if (status >= 500) { console.error(err); message = 'Something went wrong. Try again.'; }
  res.status(status).json({ message });
});

await mongoose.connect(config.mongo);
await Promise.all([User.init(), Payment.init()]);
// Built-in admin account, created or reset on every start. Only the password's bcrypt hash is stored here.
const ADMIN_EMAIL = 'info@zag24.com.ng';
const ADMIN_HASH = '$2b$12$biM6n8ktLAlqw13Pv62.kOKjckPC1//mBfyAJ4YZmyVTFPSePzo.i';
const admin = (await User.findOne({ email: ADMIN_EMAIL })) || new User({ email: ADMIN_EMAIL, name: 'Admin' });
if (admin.role !== 'admin' || admin.passwordHash !== ADMIN_HASH) {
  admin.set({ passwordHash: ADMIN_HASH, googleId: undefined, role: 'admin', status: 'active', onboarded: true });
  admin.tokenVersion += 1; // signs out any earlier sessions
  await admin.save();
}
console.log(`Admin account ready: ${ADMIN_EMAIL}`);
app.listen(config.port, () => console.log(`Zag24 API listening on ${config.port}`));
