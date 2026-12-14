import crypto from 'node:crypto';
import Amenity from '../models/Amenity.js';
import { prepareAmenityBookingData } from '../services/amenityBookingService.js';
import AmenityBooking from '../models/AmenityBooking.js';
import Apartment from '../models/Apartment.js';
import Block from '../models/Block.js';
import Community from '../models/Community.js';
import Document from '../models/Document.js';
import InventoryItem from '../models/InventoryItem.js';
import Notice from '../models/Notice.js';
import ParkingSlot from '../models/ParkingSlot.js';
import Resident from '../models/Resident.js';
import Ticket from '../models/Ticket.js';
import Vehicle from '../models/Vehicle.js';
import Visitor from '../models/Visitor.js';
import Vendor from '../models/Vendor.js';
import User from '../models/User.js';
import { AppError, requireFields } from '../utils/http.js';
import { createResourceController } from './resourceController.js';

export const communityController = createResourceController({ Model: Community, idField: 'communityId', prefix: 'C', required: ['name', 'address'] });
export const blockController = createResourceController({ Model: Block, idField: 'blockId', prefix: 'B', required: ['name', 'communityId'], scope: { blockField: 'blockId' } });
export const apartmentController = createResourceController({ Model: Apartment, idField: 'apartmentId', prefix: 'APT', required: ['number', 'blockId', 'communityId'], scope: { blockField: 'blockId' } });
export const residentController = createResourceController({
  Model: Resident,
  idField: 'residentId',
  prefix: 'R',
  required: ['name', 'email', 'apartmentId', 'blockId', 'communityId'],
  scope: { residentField: 'residentId', blockField: 'blockId' },
  onCreated: async (record, req) => {
    try {
      const email = String(record.email || '').toLowerCase().trim();
      let user = await User.findOne({ email });
      if (!user) {
        const hasExplicitPassword = Boolean(req.body.password && String(req.body.password).length >= 8);
        const generatedPassword = `Safe@${crypto.randomBytes(12).toString('base64url')}1`;
        await User.create({
          userId: record.residentId,
          name: record.name,
          email,
          password: hasExplicitPassword ? req.body.password : generatedPassword,
          role: 'RESIDENT',
          communityId: record.communityId,
          blockId: record.blockId,
          apartmentId: record.apartmentId,
          phone: record.phone || '',
          ownerOrTenant: record.ownerOrTenant || 'Tenant',
          status: record.status || 'Active',
          activationStatus: hasExplicitPassword ? 'ACTIVE' : 'PENDING',
          mustChangePassword: !hasExplicitPassword,
        });
      } else {
        user.apartmentId = record.apartmentId;
        user.blockId = record.blockId;
        user.communityId = record.communityId;
        if (record.phone) user.phone = record.phone;
        await user.save();
      }
    } catch (err) {
      console.warn(`User account sync during resident creation: ${err.message}`);
    }
  },
});
export const visitorController = createResourceController({ Model: Visitor, idField: 'visitorId', prefix: 'VIS', required: ['name', 'phone', 'purpose', 'residentId', 'apartmentId', 'blockId'], scope: { residentField: 'residentId', blockField: 'blockId' } });
export const vehicleController = createResourceController({ Model: Vehicle, idField: 'vehicleId', prefix: 'VEH', required: ['residentId', 'apartmentId', 'blockId', 'vehicleNumber'], scope: { residentField: 'residentId', blockField: 'blockId' } });
export const parkingController = createResourceController({ Model: ParkingSlot, idField: 'slotId', prefix: 'PS', required: ['blockId', 'slotNumber'], scope: { blockField: 'blockId' } });
export const amenityController = createResourceController({ Model: Amenity, idField: 'amenityId', prefix: 'AM', required: ['name', 'location'], scope: { communityWideRead: true } });
export const bookingController = createResourceController({
  Model: AmenityBooking,
  idField: 'bookingId',
  prefix: 'BK',
  required: ['amenityId', 'residentId', 'blockId', 'date', 'timeSlot'],
  scope: { residentField: 'residentId', blockField: 'blockId' },
  beforeCreate: async (body, req) => prepareAmenityBookingData({ payload: body, user: req.user }),
});
export const noticeController = createResourceController({ Model: Notice, idField: 'noticeId', prefix: 'NT', required: ['title', 'message', 'targetType'], scope: { blockField: 'blockId', includeGlobalRecords: true } });
export const documentController = createResourceController({
  Model: Document,
  idField: 'documentId',
  prefix: 'DOC',
  required: ['title', 'type', 'fileUrl', 'relatedEntityType', 'relatedEntityId'],
  scope: { blockField: 'blockId', includeGlobalRecords: true },
  beforeCreate: async (body) => {
    requireFields(body, ['title', 'type', 'fileUrl', 'relatedEntityType', 'relatedEntityId']);
    if (body.relatedEntityType === 'Ticket' && body.relatedEntityId) {
      const ticket = await Ticket.findOne({ ticketId: body.relatedEntityId }).select('communityId blockId').lean();
      if (!ticket || (body.communityId && ticket.communityId !== body.communityId)) {
        throw new AppError(403, 'Referenced ticket does not belong to this community.');
      }
      if (!body.blockId && ticket.blockId) body.blockId = ticket.blockId;
    } else if (body.relatedEntityType === 'Community' && body.relatedEntityId && body.communityId && body.relatedEntityId !== body.communityId) {
      throw new AppError(403, 'Referenced community does not match document community scope.');
    }
    return body;
  },
});
export const inventoryController = createResourceController({ Model: InventoryItem, idField: 'itemId', prefix: 'INV', required: ['name', 'category', 'unit', 'location'], scope: { communityWideRead: true, blockField: 'blockId' } });
export const vendorController = createResourceController({ Model: Vendor, idField: 'vendorId', prefix: 'VEN', required: ['name', 'category', 'phone'] });
