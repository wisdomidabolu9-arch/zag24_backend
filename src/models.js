import mongoose from 'mongoose';
const { Schema, model } = mongoose;
mongoose.set('toJSON', { virtuals: true, versionKey: false, transform: (_, r) => { delete r._id; delete r.passwordHash; delete r.googleId; delete r.tokenVersion; return r; } });
const ref = { type: Schema.Types.ObjectId, ref: 'User', index: true };
const str = (max = 300) => ({ type: String, maxlength: max, trim: true });
const item = new Schema({ mealId: Schema.Types.ObjectId, vendorId: Schema.Types.ObjectId, name: String, price: Number, date: String, slot: String }, { _id: false });

export const User = model('User', new Schema({
  name: str(80), email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: String, googleId: String, tokenVersion: { type: Number, default: 0 },
  role: { type: String, enum: ['customer', 'vendor', 'admin'], required: true },
  status: { type: String, enum: ['active', 'pending', 'approved', 'rejected', 'suspended'], required: true },
  onboarded: { type: Boolean, default: false }, zone: str(20),
  campus: str(120), address: str(), phone: str(30), location: str(200), hours: str(120),
  preferences: { diet: str(40), allergies: str(), meals: [String], spice: str(20), budget: Number, likes: str() },
}, { timestamps: true }));
export const Meal = model('Meal', new Schema({ vendorId: ref, vendorName: String, name: { ...str(80), required: true }, description: { ...str(300), required: true }, price: { type: Number, required: true, min: 1, max: 1000000 }, image: str(500), available: { type: Boolean, default: true } }));
const purchase = { customerId: ref, customerName: String, address: { ...str(), required: true }, items: [item], total: Number, zone: String, deliveryFee: Number };
export const Order = model('Order', new Schema({ ...purchase, vendorId: ref, date: String, subscriptionId: Schema.Types.ObjectId, status: { type: String, enum: ['pending_payment', 'confirmed', 'preparing', 'out_for_delivery', 'delivered'], default: 'pending_payment' } }, { timestamps: true }));
export const Subscription = model('Subscription', new Schema({ ...purchase, type: { type: String, enum: ['daily', 'weekly', 'monthly', 'custom'] }, start: String, end: String, status: { type: String, enum: ['pending_payment', 'active'], default: 'pending_payment' } }, { timestamps: true }));
const paymentSchema = new Schema({ customerId: ref, customerName: String, senderName: { ...str(100), required: true }, reference: { ...str(100), required: true }, refType: { type: String, enum: ['orders', 'subscriptions'] }, refId: String, amount: Number, status: { type: String, enum: ['pending', 'verified', 'rejected'], default: 'pending' } }, { timestamps: true });
// One open or accepted payment per purchase, and a transfer reference can only be used once.
paymentSchema.index({ refId: 1 }, { unique: true, partialFilterExpression: { status: 'pending' } });
paymentSchema.index({ reference: 1 }, { unique: true, partialFilterExpression: { status: 'verified' } });
export const Payment = model('Payment', paymentSchema);
export const Notification = model('Notification', new Schema({ userId: String, text: String, at: { type: Date, default: Date.now } }));
export const Log = model('Log', new Schema({ actor: String, action: String, at: { type: Date, default: Date.now } }));
export const Upload = model('Upload', new Schema({ ownerId: ref, type: String, data: Buffer }, { timestamps: true }));
