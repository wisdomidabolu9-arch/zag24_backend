import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { User, Notification } from './models.js';

export const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
export const text = (v) => (typeof v === 'string' ? v.trim() : '');
export const pick = (o = {}, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
export const notify = (userId, msg, session) => Notification.create([{ userId: String(userId), text: msg }], { session });

const cookie = { httpOnly: true, secure: config.prod, sameSite: config.prod ? 'none' : 'lax', path: '/' };
export const startSession = (res, u) => res.cookie('zag24', jwt.sign({ id: u.id, v: u.tokenVersion }, config.secret, { expiresIn: '7d' }), { ...cookie, maxAge: 7 * 864e5 });
export const endSession = (res) => res.clearCookie('zag24', cookie);

export async function auth(req, res, next) {
  let t;
  try { t = jwt.verify(req.cookies.zag24, config.secret, { algorithms: ['HS256'] }); } catch { fail(401, 'Log in to continue.'); }
  const user = await User.findById(t.id);
  if (!user || user.tokenVersion !== t.v) fail(401, 'Log in to continue.');
  if (user.status === 'suspended') fail(403, 'This account is suspended.');
  req.user = user; next();
}
export const only = (...roles) => (req, res, next) => (roles.includes(req.user.role) ? next() : fail(403, 'You do not have access to this.'));
export const approved = (req, res, next) => (req.user.status === 'approved' ? next() : fail(403, 'Your kitchen is not approved yet.'));
