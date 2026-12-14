import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { OAuth2Client } from 'google-auth-library';
import { config } from './config.js';
import { User } from './models.js';
import { fail, text, notify, startSession, endSession } from './util.js';

const google = new OAuth2Client(config.googleId);
export const authRouter = Router();
const limit = rateLimit({ windowMs: 15 * 60e3, limit: 20, skipSuccessfulRequests: true,
  // Count failures per email: behind the website's proxy many students share one IP.
  skip: (req) => !req.body?.email, keyGenerator: (req) => String(req.body.email).trim().toLowerCase(), standardHeaders: true, legacyHeaders: false, message: { message: 'Too many attempts. Try again later.' } });
authRouter.use(limit);

async function create(data) {
  const role = data.role === 'vendor' ? 'vendor' : 'customer'; // admin can never be chosen by a client
  const user = await User.create({ ...data, role, status: role === 'vendor' ? 'pending' : 'active' });
  if (role === 'vendor') await notify('admin', `New vendor application: ${user.name}.`);
  return user;
}
const done = (res, user) => { if (user.status === 'suspended') fail(403, 'This account is suspended.'); startSession(res, user); res.json(user); };

authRouter.post('/register', async (req, res) => {
  const name = text(req.body.name), email = text(req.body.email).toLowerCase(), password = String(req.body.password || '');
  if (!name || !/^\S+@\S+\.\S+$/.test(email)) fail(400, 'Enter your name and a valid email.');
  if (password.length < 8 || password.length > 72) fail(400, 'Use a password of 8 to 72 characters.');
  if (await User.exists({ email })) fail(409, 'That email already has an account. Log in instead.');
  done(res, await create({ name, email, role: req.body.role, passwordHash: await bcrypt.hash(password, 12) }));
});
authRouter.post('/login', async (req, res) => {
  const user = await User.findOne({ email: text(req.body.email).toLowerCase() });
  if (!user?.passwordHash || !(await bcrypt.compare(String(req.body.password || ''), user.passwordHash))) fail(401, 'Wrong email or password. If you signed up with Google, use the Google button.');
  done(res, user);
});
authRouter.post('/google', async (req, res) => {
  let p;
  try { p = (await google.verifyIdToken({ idToken: String(req.body.credential), audience: config.googleId })).getPayload(); } catch { fail(401, 'Google sign-in failed. Try again.'); }
  if (!p.email_verified) fail(401, 'Your Google email is not verified.');
  let user = await User.findOne({ email: p.email.toLowerCase() });
  if (!user) user = await create({ name: (p.name || p.email).slice(0, 80), email: p.email, googleId: p.sub, role: req.body.role });
  else if (!user.googleId) {
    // Email sign-ups are unverified, so Google's proof of ownership replaces any earlier password and sessions.
    user.googleId = p.sub;
    if (user.role !== 'admin') { user.passwordHash = undefined; user.tokenVersion += 1; }
    await user.save();
  } else if (user.googleId !== p.sub) fail(401, 'Google sign-in failed for this account.');
  done(res, user);
});
authRouter.post('/logout', (req, res) => { endSession(res); res.json({ ok: true }); });
