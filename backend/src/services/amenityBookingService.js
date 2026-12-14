import Amenity from '../models/Amenity.js';
import AmenityBooking from '../models/AmenityBooking.js';
import Block from '../models/Block.js';
import User from '../models/User.js';
import { AppError, nextPublicId } from '../utils/http.js';

export const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export async function prepareAmenityBookingData({ payload = {}, user }) {
  if (!['RESIDENT', 'MAIN_ADMIN', 'BLOCK_SUB_ADMIN', 'FACILITY_MANAGER'].includes(user.role)) {
    throw new AppError(403, 'You are not authorized to create amenity bookings.');
  }

  let residentId = user.role === 'RESIDENT' ? user.userId : payload.residentId;
  let blockId = user.role === 'RESIDENT' ? user.blockId : payload.blockId;

  if (!residentId) {
    throw new AppError(400, 'residentId is required for amenity booking.');
  }

  const resident = await User.findOne({ userId: residentId, role: 'RESIDENT' }).lean();
  if (!resident) {
    throw new AppError(404, 'Resident not found.');
  }

  if (user.role === 'BLOCK_SUB_ADMIN' && resident.blockId !== user.blockId) {
    throw new AppError(403, 'Cannot create amenity bookings for residents outside your block.');
  }

  if (user.communityId && resident.communityId && resident.communityId !== user.communityId && user.role !== 'MAIN_ADMIN') {
    throw new AppError(403, 'Resident belongs to a different community.');
  }

  blockId = resident.blockId || blockId;
  if (!blockId) {
    throw new AppError(400, 'blockId is required for amenity booking.');
  }
  const block = await Block.findOne({ blockId }).select('blockId communityId').lean();
  if (!block || (resident.communityId && block.communityId !== resident.communityId)) {
    throw new AppError(403, 'Block does not belong to resident community.');
  }

  let amenity = null;
  const amenityScope = resident.communityId ? { communityId: resident.communityId } : {};
  if (payload.amenityId) {
    amenity = await Amenity.findOne({ amenityId: payload.amenityId }).lean();
  } else {
    const searchTerm = String(payload.amenity || payload.amenityName || payload.name || '').trim();
    if (searchTerm) {
      amenity = await Amenity.findOne({ ...amenityScope, name: new RegExp(escapeRegExp(searchTerm), 'i') }).lean();
    }
  }

  if (!amenity) {
    throw new AppError(404, 'Amenity not found.');
  }
  if (!amenity.communityId || amenity.communityId !== resident.communityId) {
    throw new AppError(403, 'Amenity belongs to a different community.');
  }
  if (amenity.status === 'Maintenance' || amenity.status === 'Closed') {
    throw new AppError(409, `${amenity.name} is currently unavailable (${amenity.status}).`);
  }

  if (!payload.date || !payload.timeSlot) {
    throw new AppError(400, 'Booking date and timeSlot are required.');
  }

  const bookingDate = new Date(payload.date);
  if (Number.isNaN(bookingDate.getTime())) {
    throw new AppError(400, 'Invalid booking date.');
  }
  bookingDate.setUTCHours(0, 0, 0, 0);

  const timeSlot = String(payload.timeSlot).trim();
  const conflict = await AmenityBooking.findOne({
    amenityId: amenity.amenityId,
    date: bookingDate,
    timeSlot,
    status: { $in: ['Pending', 'Approved'] },
  }).lean();

  if (conflict) {
    throw new AppError(409, `${amenity.name} is already booked for ${timeSlot} on that date.`);
  }

  // Resident bookings always enter Pending approval workflow; never auto-approve for residents.
  const allowedStatuses = ['Pending', 'Approved', 'Rejected', 'Cancelled'];
  const requestedStatus = allowedStatuses.includes(payload.status) ? payload.status : 'Pending';
  const status = user.role === 'RESIDENT' ? 'Pending' : requestedStatus;

  const charge = user.role === 'RESIDENT' || payload.charge === undefined
    ? Number(amenity.charge || 0)
    : Number(payload.charge);
  if (!Number.isFinite(charge) || charge < 0) {
    throw new AppError(400, 'Amenity booking charge must be a non-negative number.');
  }

  return {
    amenityId: amenity.amenityId,
    amenityName: amenity.name,
    residentId,
    blockId,
    communityId: resident.communityId,
    date: bookingDate,
    timeSlot,
    status,
    charge,
  };
}

export async function createAmenityBooking({ payload = {}, user }) {
  const data = await prepareAmenityBookingData({ payload, user });
  const bookingId = await nextPublicId(AmenityBooking, 'bookingId', 'BK');
  return AmenityBooking.create({
    bookingId,
    amenityId: data.amenityId,
    residentId: data.residentId,
    blockId: data.blockId,
    communityId: data.communityId,
    date: data.date,
    timeSlot: data.timeSlot,
    status: data.status,
    charge: data.charge,
  });
}
