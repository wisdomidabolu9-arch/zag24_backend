import { Router } from 'express';
import multer from 'multer';
import mongoose from 'mongoose';
import { config } from './config.js';
import { User, Meal, Order, Subscription, Payment, Notification, Log, Upload } from './models.js';
import { deliveryFee } from './delivery.js';
import { auth, only, approved, fail, text, pick, notify } from './util.js';

export const api = Router();

// Meal photos are public so <img> tags can load them.
api.get('/uploads/:id', async (req, res) => {
  const f = await Upload.findById(req.params.id);
  if (!f) fail(404, 'Not found.');
  res.set({ 'Content-Type': f.type, 'Cache-Control': 'public, max-age=31536000, immutable' }).send(f.data);
});

api.use(auth);
api.use((req, res, next) => {
  if (req.method !== 'GET') res.on('finish', () => { if (res.statusCode < 400) Log.create({ actor: req.user.email, action: `${req.method} ${req.originalUrl}` }).catch(console.error); });
  next();
});

// Profile
api.get('/me', (req, res) => res.json(req.user));
api.patch('/me', async (req, res) => {
  const fields = ['name', 'campus', 'address', 'phone', 'location', 'hours', 'zone'];
  const body = pick(req.body, fields);
  if (body.name !== undefined && !text(body.name)) fail(400, 'Name cannot be empty.');
  if (req.body.onboarded === true) body.onboarded = true;
  req.user.set(body); await req.user.save();
  if (body.name && req.user.role === 'vendor') await Meal.updateMany({ vendorId: req.user.id }, { vendorName: req.user.name });
  res.json(req.user);
});
api.put('/me/preferences', async (req, res) => {
  req.user.preferences = pick(req.body, ['diet', 'allergies', 'meals', 'spice', 'budget', 'likes']);
  await req.user.save(); res.json(req.user);
});
api.get('/vendors', async (req, res) => {
  const list = await User.find({ role: 'vendor', status: 'approved' }).select('name location hours phone');
  res.json(list.map((v) => pick(v, ['id', 'name', 'location', 'hours', 'phone'])));
});
api.get('/notifications', async (req, res) => {
  const ids = [req.user.id, ...(req.user.role === 'admin' ? ['admin'] : [])];
  res.json(await Notification.find({ userId: { $in: ids } }).sort('-at').limit(100));
});

// Uploads
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1e6, files: 1 } }).single('file');
const sniff = (b) => (b.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'image/jpeg' : b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'image/png' : b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP' ? 'image/webp' : null);
api.post('/uploads', only('vendor'), approved, upload, async (req, res) => {
  const type = req.file && sniff(req.file.buffer);
  if (!type) fail(400, 'Use a JPG, PNG or WebP under 1MB.');
  const f = await Upload.create({ ownerId: req.user.id, type, data: req.file.buffer });
  res.status(201).json({ url: `${config.publicUrl || `${req.protocol}://${req.get('host')}`}/uploads/${f.id}` });
});

// Meals
const mealBody = (b) => pick(b, ['name', 'description', 'price', 'image', 'available']);
api.get('/meals', async (req, res) => {
  const ok = await User.find({ role: 'vendor', status: 'approved' }).distinct('_id');
  res.json(await Meal.find({ $or: [{ vendorId: { $in: ok } }, { vendorId: req.user._id }] }));
});
api.post('/meals', only('vendor'), approved, async (req, res) => res.status(201).json(await Meal.create({ ...mealBody(req.body), vendorId: req.user.id, vendorName: req.user.name })));
api.put('/meals/:id', only('vendor'), approved, async (req, res) => {
  const m = await Meal.findOneAndUpdate({ _id: req.params.id, vendorId: req.user.id }, mealBody(req.body), { new: true, runValidators: true });
  if (!m) fail(404, 'Meal not found.');
  res.json(m);
});
api.delete('/meals/:id', only('vendor'), approved, async (req, res) => {
  if (!(await Meal.findOneAndDelete({ _id: req.params.id, vendorId: req.user.id }))) fail(404, 'Meal not found.');
  res.json({ ok: true });
});

// Orders and subscriptions. Prices always come from the database, never from the client.
async function priceItems(items) {
  if (!Array.isArray(items) || !items.length || items.length > 186) fail(400, 'Choose at least one meal.');
  const vendors = (await User.find({ role: 'vendor', status: 'approved' }).distinct('_id')).map(String);
  const meals = await Meal.find({ _id: { $in: items.map((i) => i.mealId) }, available: true });
  const lines = items.map((i) => {
    const m = meals.find((x) => x.id === i.mealId);
    if (!m || !vendors.includes(String(m.vendorId))) fail(400, 'One of those meals is no longer available.');
    return { mealId: m._id, vendorId: m.vendorId, name: m.name, price: m.price, date: i.date, slot: i.slot };
  });
  return { lines, total: lines.reduce((s, l) => s + l.price, 0) };
}
const feeFor = (zone) => deliveryFee(zone) ?? fail(400, 'Choose your delivery area.');
const owner = (u) => (u.role === 'admin' ? {} : { customerId: u._id });
api.get('/orders', async (req, res) => {
  const q = req.user.role === 'vendor' ? { vendorId: req.user._id, status: { $ne: 'pending_payment' } } : owner(req.user);
  res.json(await Order.find(q).sort({ createdAt: -1, date: 1 }).limit(1000));
});
api.post('/orders', only('customer'), async (req, res) => {
  const { lines, total } = await priceItems(req.body.items);
  if (new Set(lines.map((l) => String(l.vendorId))).size > 1) fail(400, 'Order from one kitchen at a time.');
  res.status(201).json(await Order.create({ customerId: req.user.id, customerName: req.user.name, address: text(req.body.address), zone: req.body.zone, deliveryFee: feeFor(req.body.zone), items: lines, total: total + feeFor(req.body.zone), vendorId: lines[0].vendorId }));
});
const NEXT = { confirmed: 'preparing', preparing: 'out_for_delivery', out_for_delivery: 'delivered' };
api.patch('/orders/:id', only('vendor'), approved, async (req, res) => {
  const o = await Order.findOne({ _id: req.params.id, vendorId: req.user.id });
  if (!o) fail(404, 'Order not found.');
  if (!NEXT[o.status] || NEXT[o.status] !== req.body.status) fail(400, 'That status change is not allowed.');
  o.status = req.body.status; await o.save();
  await notify(o.customerId, `Order ${o.id.slice(-6)} is now ${o.status.replaceAll('_', ' ')}.`);
  res.json(o);
});
api.get('/subscriptions', async (req, res) => {
  const q = req.user.role === 'vendor' ? { 'items.vendorId': req.user._id, status: 'active' } : owner(req.user);
  const list = (await Subscription.find(q).sort('-createdAt')).map((s) => s.toJSON());
  if (req.user.role === 'vendor') list.forEach((s) => { s.items = s.items.filter((i) => String(i.vendorId) === req.user.id); s.total = s.items.reduce((n, i) => n + i.price, 0); });
  res.json(list);
});
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
api.post('/subscriptions', only('customer'), async (req, res) => {
  const { lines, total } = await priceItems(req.body.items);
  const seen = new Set();
  for (const l of lines) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(l.date) || !(l.date > today()) || !['Breakfast', 'Lunch', 'Dinner'].includes(l.slot) || seen.has(l.date + l.slot)) fail(400, 'Check your delivery dates and meal times.');
    seen.add(l.date + l.slot);
  }
  const dates = lines.map((l) => l.date).sort();
  if ((new Date(dates.at(-1)) - new Date(dates[0])) / 864e5 > 61) fail(400, 'A plan can cover at most 62 days.');
  res.status(201).json(await Subscription.create({ customerId: req.user.id, customerName: req.user.name, address: text(req.body.address), type: req.body.type, start: dates[0], end: dates.at(-1), items: lines, zone: req.body.zone, deliveryFee: feeFor(req.body.zone) * lines.length, total: total + feeFor(req.body.zone) * lines.length }));
});

// Payments
api.get('/payments/account', (req, res) => res.json(config.account));
api.get('/payments', only('customer', 'admin'), async (req, res) => res.json(await Payment.find(owner(req.user)).sort('-createdAt').limit(1000)));
const MODEL = { orders: Order, subscriptions: Subscription };
api.post('/payments', only('customer'), async (req, res) => {
  const { refType, refId } = req.body;
  const target = MODEL[refType] && (await MODEL[refType].findOne({ _id: refId, customerId: req.user.id, status: 'pending_payment' }));
  if (!target) fail(404, 'Nothing is awaiting payment here.');
  const p = await Payment.create({ customerId: req.user.id, customerName: req.user.name, senderName: req.body.senderName, reference: text(req.body.reference).toUpperCase(), refType, refId: target.id, amount: target.total });
  await notify('admin', `${req.user.name} submitted a payment to verify.`);
  res.status(201).json(p);
});
api.patch('/payments/:id', only('admin'), async (req, res) => {
  const { status } = req.body;
  if (!['verified', 'rejected'].includes(status)) fail(400, 'Invalid status.');
  let payment;
  await mongoose.connection.transaction(async (session) => {
    payment = await Payment.findOneAndUpdate({ _id: req.params.id, status: 'pending' }, { status }, { new: true, session });
    if (!payment) fail(409, 'This payment was already handled.');
    if (status === 'verified') {
      const orders = payment.refType === 'orders';
      const t = await MODEL[payment.refType].findOneAndUpdate({ _id: payment.refId, status: 'pending_payment' }, { status: orders ? 'confirmed' : 'active' }, { new: true, session });
      if (!t) fail(409, 'This purchase is no longer awaiting payment.');
      if (orders) await notify(t.vendorId, `New order ${t.id.slice(-6)}.`, session);
      else {
        await Order.insertMany(t.items.map((i) => ({ customerId: t.customerId, customerName: t.customerName, vendorId: i.vendorId, items: [i.toObject()], total: i.price + t.deliveryFee / t.items.length, deliveryFee: t.deliveryFee / t.items.length, zone: t.zone, date: i.date, address: t.address, status: 'confirmed', subscriptionId: t._id })), { session });
        for (const v of new Set(t.items.map((i) => String(i.vendorId)))) await notify(v, 'You have new scheduled meals.', session);
      }
    }
    await notify(payment.customerId, `Your payment was ${status}.`, session);
  });
  res.json(payment);
});

// Admin
api.get('/admin/users', only('admin'), async (req, res) => res.json(await User.find().sort('-createdAt')));
api.patch('/admin/users/:id', only('admin'), async (req, res) => {
  const u = await User.findById(req.params.id);
  if (!u || u.role === 'admin') fail(404, 'Account not found.');
  const allowed = u.role === 'vendor' ? ['approved', 'rejected', 'suspended'] : ['active', 'suspended'];
  if (!allowed.includes(req.body.status)) fail(400, 'Invalid status.');
  u.status = req.body.status; await u.save();
  await notify(u.id, `Your account is now ${u.status}.`);
  res.json(u);
});
api.get('/admin/audit-logs', only('admin'), async (req, res) => res.json(await Log.find().sort('-at').limit(500)));
