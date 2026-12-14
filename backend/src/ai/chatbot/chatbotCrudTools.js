import crypto from 'node:crypto';
import Apartment from '../../models/Apartment.js';
import Bill from '../../models/Bill.js';
import Block from '../../models/Block.js';
import Notice from '../../models/Notice.js';
import Resident from '../../models/Resident.js';
import Technician from '../../models/Technician.js';
import Ticket from '../../models/Ticket.js';
import User from '../../models/User.js';
import Visitor from '../../models/Visitor.js';
import WorkOrder from '../../models/WorkOrder.js';
import { analyzeComplaintWithAI } from '../complaintAnalyzer.js';
import { createAmenityBooking } from '../../services/amenityBookingService.js';
import { createBlockFromChat } from '../../services/chatbotCrudService.js';
import { writeAudit } from '../../utils/audit.js';
import { AppError, nextPublicId } from '../../utils/http.js';

const VALID_TICKET_STATUSES = ['New', 'Assigned', 'In Progress', 'Resolved', 'Closed'];

const need = (entities, fields) => {
  const missing = fields.filter(
    (field) => entities[field] === undefined || entities[field] === null || String(entities[field]).trim() === ''
  );
  if (missing.length) {
    throw new AppError(400, `Missing required fields: ${missing.join(', ')}`, { missing });
  }
};

const result = (message, data) => ({ executed: true, message, data });

function assertCommunityAccess(user, targetCommunityId, message = 'Target record is outside your community.') {
  if (user.role !== 'MAIN_ADMIN' && targetCommunityId !== user.communityId) {
    throw new AppError(403, message);
  }
}

function assertBlockAccess(user, targetBlockId, targetCommunityId = null, message = 'Target record is outside your assigned block.') {
  if (targetCommunityId !== null && targetCommunityId !== undefined) {
    assertCommunityAccess(user, targetCommunityId);
  }
  if (user.role === 'BLOCK_SUB_ADMIN' && targetBlockId !== user.blockId) {
    throw new AppError(403, message);
  }
}

export async function executeChatbotCrud({ intent, entities = {}, user }) {
  if (intent === 'CREATE_BLOCK') {
    return createBlockFromChat({ user, blockName: entities.blockName });
  }

  if (intent === 'CREATE_TICKET') {
    if (!['RESIDENT', 'MAIN_ADMIN', 'BLOCK_SUB_ADMIN', 'FACILITY_MANAGER'].includes(user.role)) {
      throw new AppError(403, 'You are not authorized to create tickets.');
    }
    need(entities, ['title', 'description']);
    const residentId = user.role === 'RESIDENT' ? user.userId : entities.residentId;
    if (!residentId) {
      throw new AppError(400, 'residentId is required to create a ticket on behalf of a resident.');
    }
    const resident = await User.findOne({ userId: residentId, role: 'RESIDENT' });
    if (!resident) throw new AppError(404, 'Resident not found.');

    assertBlockAccess(user, resident.blockId, 'You can only create tickets for residents in your assigned block.');
    if (user.communityId && resident.communityId !== user.communityId && user.role !== 'MAIN_ADMIN') {
      throw new AppError(403, 'Resident belongs to another community.');
    }

    const analysis = await analyzeComplaintWithAI({
      title: entities.title,
      description: entities.description,
      category: entities.category,
    });
    const ticketId = await nextPublicId(Ticket, 'ticketId', 'TK');
    const ticket = await Ticket.create({
      ticketId,
      title: entities.title,
      description: entities.description,
      residentId,
      apartmentId: resident.apartmentId,
      blockId: resident.blockId,
      communityId: resident.communityId,
      category: analysis.category,
      severity: analysis.severity,
      safetyRisk: analysis.safetyRisk,
      suggestedAction: analysis.suggestedAction,
      humanApprovalRequired: analysis.safetyRisk,
      priority: analysis.severity,
      aiAnalysis: {
        ...analysis,
        humanApprovalRequired: analysis.safetyRisk,
        reviewedByHuman: false,
        createdAt: new Date(),
      },
      status: 'New',
      timeline: [{ message: 'Ticket created through confirmed chatbot action', actor: user.userId }],
    });
    await writeAudit({
      action: 'CHATBOT_TICKET_CREATED',
      entityType: 'Ticket',
      entityId: ticketId,
      actorId: user.userId,
      message: `${ticketId} created after confirmation.`,
    });
    return result(`${ticketId} was created successfully.`, ticket);
  }

  if (intent === 'CREATE_NOTICE') {
    if (!['MAIN_ADMIN', 'BLOCK_SUB_ADMIN'].includes(user.role)) {
      throw new AppError(403, 'Only administrators can create notices.');
    }
    need(entities, ['title', 'message']);
    const noticeId = await nextPublicId(Notice, 'noticeId', 'NT');
    const targetBlockId = user.role === 'BLOCK_SUB_ADMIN' ? user.blockId : entities.blockId || null;
    let targetCommunityId = user.role === 'MAIN_ADMIN' ? entities.communityId || user.communityId : user.communityId;
    if (targetBlockId) {
      const block = await Block.findOne({ blockId: targetBlockId }).select('blockId communityId').lean();
      if (!block) throw new AppError(404, 'Target block not found.');
      if (targetCommunityId && block.communityId !== targetCommunityId) {
        throw new AppError(403, 'Target block belongs to another community.');
      }
      targetCommunityId = block.communityId;
    }
    assertCommunityAccess(user, targetCommunityId, 'Notice cannot target another community.');
    const record = await Notice.create({
      noticeId,
      title: entities.title,
      message: entities.message,
      targetType: user.role === 'BLOCK_SUB_ADMIN' ? 'Block' : entities.targetType || 'Community',
      communityId: targetCommunityId,
      blockId: targetBlockId,
      createdBy: user.userId,
    });
    await writeAudit({
      action: 'CHATBOT_NOTICE_CREATED',
      entityType: 'Notice',
      entityId: noticeId,
      actorId: user.userId,
      message: 'Notice created after confirmation.',
    });
    return result(`${noticeId} was created successfully.`, record);
  }

  if (intent === 'GENERATE_BILL') {
    if (!['MAIN_ADMIN', 'BLOCK_SUB_ADMIN', 'FACILITY_MANAGER'].includes(user.role)) {
      throw new AppError(403, 'Only administrators or facility managers can generate bills.');
    }
    need(entities, ['ticketId']);
    const ticket = await Ticket.findOne({ ticketId: entities.ticketId });
    if (!ticket) throw new AppError(404, 'Ticket not found.');
    assertBlockAccess(user, ticket.blockId, ticket.communityId, 'Ticket is outside your block.');
    if (await Bill.exists({ ticketId: ticket.ticketId })) {
      throw new AppError(409, 'A bill already exists for this ticket.');
    }
    const serviceCharge = Number(entities.serviceCharge ?? 300);
    const partsCharge = Number(entities.partsCharge ?? 200);
    if (!Number.isFinite(serviceCharge) || !Number.isFinite(partsCharge) || serviceCharge < 0 || partsCharge < 0) {
      throw new AppError(400, 'Charges must be non-negative finite numbers.');
    }
    const billId = await nextPublicId(Bill, 'billId', 'BILL');
    const bill = await Bill.create({
      billId,
      ticketId: ticket.ticketId,
      residentId: ticket.residentId,
      apartmentId: ticket.apartmentId,
      blockId: ticket.blockId,
      communityId: ticket.communityId,
      serviceCharge,
      partsCharge,
      totalAmount: serviceCharge + partsCharge,
      paymentStatus: 'Pending',
      billType: 'Repair',
      dueDate: new Date(Date.now() + 14 * 86400000),
    });
    await writeAudit({
      action: 'CHATBOT_BILL_CREATED',
      entityType: 'Bill',
      entityId: billId,
      actorId: user.userId,
      message: 'Bill created after confirmation.',
    });
    return result(`${billId} was generated successfully.`, bill);
  }

  if (intent === 'CREATE_VISITOR_REQUEST') {
    if (!['RESIDENT', 'MAIN_ADMIN', 'BLOCK_SUB_ADMIN', 'SECURITY'].includes(user.role)) {
      throw new AppError(403, 'You are not authorized to create visitor requests.');
    }
    need(entities, ['name', 'phone', 'purpose']);
    const cleanPhone = String(entities.phone).replace(/\D/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      throw new AppError(400, 'Please provide a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.');
    }
    const residentId = user.role === 'RESIDENT' ? user.userId : entities.residentId;
    need({ residentId }, ['residentId']);
    const resident = await User.findOne({ userId: residentId, role: 'RESIDENT' });
    if (!resident) throw new AppError(404, 'Resident not found.');
    assertCommunityAccess(user, resident.communityId, 'Resident belongs to another community.');
    if (['BLOCK_SUB_ADMIN', 'SECURITY'].includes(user.role) && resident.blockId !== user.blockId) {
      throw new AppError(403, 'Resident is outside your assigned block.');
    }
    const visitorId = await nextPublicId(Visitor, 'visitorId', 'VIS');
    const record = await Visitor.create({
      visitorId,
      name: entities.name,
      phone: cleanPhone,
      purpose: entities.purpose,
      residentId,
      apartmentId: resident.apartmentId,
      blockId: resident.blockId,
      communityId: resident.communityId,
      status: 'Pending',
    });
    await writeAudit({
      action: 'CHATBOT_VISITOR_CREATED',
      entityType: 'Visitor',
      entityId: visitorId,
      actorId: user.userId,
      message: 'Visitor request created after confirmation.',
    });
    return result(`${visitorId} visitor request was created.`, record);
  }

  if (intent === 'CREATE_AMENITY_BOOKING') {
    const record = await createAmenityBooking({ payload: entities, user });
    await writeAudit({
      action: 'CHATBOT_BOOKING_CREATED',
      entityType: 'AmenityBooking',
      entityId: record.bookingId,
      actorId: user.userId,
      message: `${record.bookingId} (${record.status}) created after confirmation.`,
    });
    return result(
      `Amenity booking ${record.bookingId} created with status ${record.status} for ${record.timeSlot}.`,
      record
    );
  }

  if (intent === 'UPDATE_TICKET_STATUS') {
    if (!['MAIN_ADMIN', 'BLOCK_SUB_ADMIN', 'FACILITY_MANAGER', 'TECHNICIAN'].includes(user.role)) {
      throw new AppError(403, 'You are not authorized to update ticket status.');
    }
    need(entities, ['ticketId', 'status']);
    if (!VALID_TICKET_STATUSES.includes(entities.status)) {
      throw new AppError(400, `Invalid status. Allowed: ${VALID_TICKET_STATUSES.join(', ')}`);
    }
    const ticket = await Ticket.findOne({ ticketId: entities.ticketId });
    if (!ticket) throw new AppError(404, 'Ticket not found.');
    if (user.role === 'TECHNICIAN' && ticket.assignedTechnicianId !== user.technicianId) {
      throw new AppError(403, 'Ticket is not assigned to you.');
    }
    assertBlockAccess(user, ticket.blockId, ticket.communityId, 'Ticket is outside your block.');
    ticket.status = entities.status;
    if (entities.status === 'Resolved') ticket.resolvedAt = new Date();
    if (entities.status === 'Closed') ticket.closedAt = new Date();
    ticket.timeline.push({ message: `Status updated to ${entities.status} through chatbot`, actor: user.userId });
    await ticket.save();
    await writeAudit({
      action: 'CHATBOT_TICKET_STATUS_UPDATED',
      entityType: 'Ticket',
      entityId: ticket.ticketId,
      actorId: user.userId,
      message: `Status updated to ${entities.status}.`,
    });
    return result(`${ticket.ticketId} is now ${ticket.status}.`, ticket);
  }

  if (intent === 'ASSIGN_TECHNICIAN') {
    if (!['MAIN_ADMIN', 'BLOCK_SUB_ADMIN', 'FACILITY_MANAGER'].includes(user.role)) {
      throw new AppError(403, 'You are not authorized to assign technicians.');
    }
    need(entities, ['ticketId', 'technicianId']);
    const [ticket, tech] = await Promise.all([
      Ticket.findOne({ ticketId: entities.ticketId }),
      Technician.findOne({ technicianId: entities.technicianId }),
    ]);
    if (!ticket || !tech) throw new AppError(404, 'Ticket or technician not found.');
    assertBlockAccess(user, ticket.blockId, ticket.communityId, 'Ticket is outside your block.');
    if (tech.communityId !== ticket.communityId || (tech.blockId && tech.blockId !== ticket.blockId)) {
      throw new AppError(400, 'Technician is not assigned to this ticket location.');
    }
    ticket.assignedTechnicianId = tech.technicianId;
    if (ticket.status === 'New') ticket.status = 'Assigned';
    ticket.timeline.push({ message: `Technician assigned: ${tech.name}`, actor: user.userId });
    await ticket.save();
    let order = await WorkOrder.findOne({ ticketId: ticket.ticketId });
    if (!order) {
      const workOrderId = await nextPublicId(WorkOrder, 'workOrderId', 'WO');
      order = await WorkOrder.create({
        workOrderId,
        ticketId: ticket.ticketId,
        technicianId: tech.technicianId,
        blockId: ticket.blockId,
        communityId: ticket.communityId,
        title: ticket.title,
        description: ticket.description,
        status: 'Assigned',
      });
    } else if (order.technicianId !== tech.technicianId) {
      order.technicianId = tech.technicianId;
      order.status = 'Assigned';
      await order.save();
    }
    await writeAudit({
      action: 'CHATBOT_TECHNICIAN_ASSIGNED',
      entityType: 'Ticket',
      entityId: ticket.ticketId,
      actorId: user.userId,
      message: `${tech.technicianId} assigned after confirmation.`,
    });
    return result(`${tech.name} was assigned to ${ticket.ticketId}.`, { ticket, workOrder: order });
  }

  if (intent === 'CREATE_APARTMENT') {
    if (user.role !== 'MAIN_ADMIN') {
      throw new AppError(403, 'Only Main Admin can create apartments.');
    }
    need(entities, ['number', 'blockId']);
    const block = await Block.findOne({ blockId: entities.blockId }).lean();
    if (!block) throw new AppError(404, 'Block not found.');
    const apartmentId = await nextPublicId(Apartment, 'apartmentId', 'APT');
    const record = await Apartment.create({
      apartmentId,
      number: entities.number,
      floorNumber: entities.floorNumber || '',
      blockId: block.blockId,
      communityId: block.communityId,
      status: entities.status || 'Vacant',
    });
    await writeAudit({
      action: 'CHATBOT_APARTMENT_CREATED',
      entityType: 'Apartment',
      entityId: apartmentId,
      actorId: user.userId,
      message: 'Apartment created after confirmation.',
    });
    return result(`${apartmentId} was created.`, record);
  }

  if (intent === 'CREATE_RESIDENT') {
    if (!['MAIN_ADMIN', 'BLOCK_SUB_ADMIN', 'FACILITY_MANAGER'].includes(user.role)) {
      throw new AppError(403, 'You are not authorized to onboard residents.');
    }
    need(entities, ['name', 'email', 'phone', 'apartmentId', 'blockId']);
    assertBlockAccess(user, entities.blockId, null, 'Cannot onboard residents outside your assigned block.');

    const cleanEmail = String(entities.email).toLowerCase().trim();
    if (await User.exists({ email: cleanEmail })) {
      throw new AppError(409, 'A user account with this email already exists.');
    }
    const apartment = await Apartment.findOne({ apartmentId: entities.apartmentId, blockId: entities.blockId }).lean();
    if (!apartment) {
      throw new AppError(400, 'Apartment not found in the specified block.');
    }
    assertCommunityAccess(user, apartment.communityId, 'Apartment belongs to another community.');

    const userId = await nextPublicId(User, 'userId', 'U');
    const temporaryPassword = `Safe@${crypto.randomBytes(12).toString('base64url')}1`;
    const account = await User.create({
      userId,
      name: entities.name,
      email: cleanEmail,
      password: temporaryPassword,
      phone: entities.phone,
      role: 'RESIDENT',
      communityId: apartment.communityId || user.communityId,
      blockId: apartment.blockId,
      apartmentId: apartment.apartmentId,
      activationStatus: 'PENDING',
      mustChangePassword: true,
      status: 'Active',
    });
    await Resident.create({
      residentId: userId,
      name: entities.name,
      email: cleanEmail,
      phone: entities.phone,
      apartmentId: apartment.apartmentId,
      blockId: apartment.blockId,
      communityId: apartment.communityId || user.communityId,
      status: 'Active',
    });
    await writeAudit({
      action: 'CHATBOT_RESIDENT_CREATED',
      entityType: 'Resident',
      entityId: userId,
      actorId: user.userId,
      message: 'Resident created with pending activation.',
    });
    return result(`${userId} was created with pending activation.`, {
      userId: account.userId,
      activationStatus: account.activationStatus,
    });
  }

  throw new AppError(400, `Unsupported write operation: ${intent}`);
}
