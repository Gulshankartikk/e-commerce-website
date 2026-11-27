import User from '../models/User.js';
import AppError from '../utils/AppError.js';
import catchAsync from '../utils/catchAsync.js';

/** GET /addresses */
export const getAddresses = catchAsync(async (req, res) => {
  res.json({ success: true, addresses: req.user.addresses });
});

/** POST /addresses */
export const addAddress = catchAsync(async (req, res, next) => {
  const { fullName, phone, line1, line2 = '', city, state, pincode, country = 'India', isDefault } = req.body;
  if (!fullName || !phone || !line1 || !city || !state || !pincode) {
    return next(new AppError('All address fields are required', 400));
  }
  if (!/^\d{6}$/.test(String(pincode))) return next(new AppError('Pincode must be 6 digits', 400));
  if (!/^[6-9]\d{9}$/.test(String(phone).replace(/\D/g, '').slice(-10))) {
    return next(new AppError('Please enter a valid 10-digit mobile number', 400));
  }
  const user = await User.findById(req.user._id);
  const makeDefault = Boolean(isDefault) || user.addresses.length === 0;
  if (makeDefault) {
    user.addresses.forEach((a) => (a.isDefault = false));
  }
  user.addresses.push({ fullName, phone, line1, line2, city, state, pincode, country, isDefault: makeDefault });
  await user.save({ validateBeforeSave: false });
  res.status(201).json({ success: true, addresses: user.addresses });
});

/** PUT /addresses/:addressId */
export const updateAddress = catchAsync(async (req, res, next) => {
  const user = await User.findById(req.user._id);
  const address = user.addresses.id(req.params.addressId);
  if (!address) return next(new AppError('Address not found', 404));
  if (req.body.pincode !== undefined && !/^\d{6}$/.test(String(req.body.pincode))) {
    return next(new AppError('Pincode must be 6 digits', 400));
  }
  if (req.body.phone !== undefined && !/^[6-9]\d{9}$/.test(String(req.body.phone).replace(/\D/g, '').slice(-10))) {
    return next(new AppError('Please enter a valid 10-digit mobile number', 400));
  }
  if (req.body.isDefault) user.addresses.forEach((a) => (a.isDefault = false));
  const allowed = ['fullName', 'phone', 'line1', 'line2', 'city', 'state', 'pincode', 'country', 'isDefault'];
  for (const field of allowed) {
    if (req.body[field] !== undefined) address[field] = req.body[field];
  }
  await user.save({ validateBeforeSave: false });
  res.json({ success: true, addresses: user.addresses });
});

/** DELETE /addresses/:addressId */
export const deleteAddress = catchAsync(async (req, res, next) => {
  const user = await User.findById(req.user._id);
  const address = user.addresses.id(req.params.addressId);
  if (!address) return next(new AppError('Address not found', 404));
  const wasDefault = address.isDefault;
  address.deleteOne();
  if (wasDefault && user.addresses.length) user.addresses[0].isDefault = true;
  await user.save({ validateBeforeSave: false });
  res.json({ success: true, addresses: user.addresses });
});
