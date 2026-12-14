import Apartment from '../models/Apartment.js';
import Block from '../models/Block.js';
import Community from '../models/Community.js';
import Resident from '../models/Resident.js';
import User from '../models/User.js';
import { AppError, asyncHandler, created, nextPublicId, ok, requireFields } from '../utils/http.js';
import { scopedFilter } from '../middleware/auth.js';
import { writeAudit } from '../utils/audit.js';

function resourceFilter(user, scope, hasCommunityField = true) {
  if (user.role === 'MAIN_ADMIN') return {};
  const communityClause = hasCommunityField ? { communityId: user.communityId || '__none__' } : {};

  if (scope.communityWideRead) {
    if (!hasCommunityField) return {};
    return communityClause;
  }
  if (scope.unrestrictedRead) {
    return hasCommunityField ? communityClause : {};
  }
  if (scope.residentUsesBlock && user.role === 'RESIDENT') {
    return { ...communityClause, [scope.blockField || 'blockId']: user.blockId || '__none__' };
  }
  if (scope.includeGlobalRecords && ['RESIDENT', 'BLOCK_SUB_ADMIN', 'SECURITY', 'TECHNICIAN'].includes(user.role)) {
    return {
      ...communityClause,
      $or: [{ [scope.blockField || 'blockId']: user.blockId || '__none__' }, { [scope.blockField || 'blockId']: null }],
    };
  }
  if (user.role === 'TECHNICIAN' && !scope.technicianField) {
    return { _id: null };
  }
  return scopedFilter(user, { ...scope, scopeByCommunity: hasCommunityField });
}

async function resolveAndValidateOwnership({ Model, body, user, scope, existingRecord = null }) {
  const hasCommunityField = Boolean(Model.schema.path('communityId') && Model.modelName !== 'Community');
  const hasBlockField = Boolean(Model.schema.path(scope.blockField || 'blockId') && Model.modelName !== 'Block');
  const blockField = scope.blockField || 'blockId';
  const residentField = scope.residentField || 'residentId';

  if (user.role !== 'MAIN_ADMIN' && hasCommunityField && body.communityId && body.communityId !== user.communityId) {
    throw new AppError(403, 'Cannot assign or move records to another community.');
  }

  let targetCommunityId = existingRecord?.communityId || null;
  if (hasCommunityField) {
    if (user.role === 'MAIN_ADMIN') {
      targetCommunityId = body.communityId || targetCommunityId;
      if (!targetCommunityId && body[blockField] && hasBlockField) {
        const block = await Block.findOne({ blockId: body[blockField] }).select('communityId').lean();
        if (block) targetCommunityId = block.communityId;
      }
      if (!targetCommunityId) targetCommunityId = user.communityId || null;
      if (targetCommunityId && !(await Community.exists({ communityId: targetCommunityId }))) {
        throw new AppError(400, `Community ${targetCommunityId} does not exist.`);
      }
    } else {
      if (!user.communityId) throw new AppError(403, 'Authenticated user lacks community assignment.');
      targetCommunityId = user.communityId;
    }
    body.communityId = targetCommunityId;
  }

  const targetBlockId = body[blockField] !== undefined ? body[blockField] : existingRecord?.[blockField];
  if (hasBlockField && targetBlockId) {
    const block = await Block.findOne({ blockId: targetBlockId }).select('blockId communityId').lean();
    if (!block) throw new AppError(400, `Block ${targetBlockId} does not exist.`);
    if (hasCommunityField && targetCommunityId && block.communityId !== targetCommunityId) {
      throw new AppError(403, `Block ${targetBlockId} belongs to a different community.`);
    }
    if (['BLOCK_SUB_ADMIN', 'SECURITY'].includes(user.role) && user.blockId && block.blockId !== user.blockId) {
      throw new AppError(403, `Block ${targetBlockId} is outside your assigned block.`);
    }
  }

  const targetApartmentId = body.apartmentId !== undefined ? body.apartmentId : existingRecord?.apartmentId;
  if (Model.schema.path('apartmentId') && targetApartmentId) {
    const apartment = await Apartment.findOne({ apartmentId: targetApartmentId }).select('apartmentId blockId communityId').lean();
    if (!apartment) throw new AppError(400, `Apartment ${targetApartmentId} does not exist.`);
    if (hasCommunityField && targetCommunityId && apartment.communityId !== targetCommunityId) {
      throw new AppError(403, `Apartment ${targetApartmentId} belongs to a different community.`);
    }
    if (hasBlockField && targetBlockId && apartment.blockId !== targetBlockId) {
      throw new AppError(400, `Apartment ${targetApartmentId} does not belong to block ${targetBlockId}.`);
    }
  }

  const targetResidentId = body[residentField] !== undefined ? body[residentField] : existingRecord?.[residentField];
  if (Model.schema.path(residentField) && Model.modelName !== 'Resident' && targetResidentId) {
    const [residentDoc, userDoc] = await Promise.all([
      Resident.findOne({ residentId: targetResidentId }).select('residentId blockId communityId apartmentId').lean(),
      User.findOne({ userId: targetResidentId }).select('userId blockId communityId apartmentId').lean(),
    ]);
    const ownerRef = residentDoc || userDoc;
    if (!ownerRef) throw new AppError(400, `Resident ${targetResidentId} does not exist.`);
    if (hasCommunityField && targetCommunityId && ownerRef.communityId !== targetCommunityId) {
      throw new AppError(403, `Resident ${targetResidentId} belongs to a different community.`);
    }
    if (hasBlockField && targetBlockId && ownerRef.blockId && ownerRef.blockId !== targetBlockId) {
      throw new AppError(400, `Resident ${targetResidentId} does not belong to block ${targetBlockId}.`);
    }
  }
}

export function createResourceController({ Model, idField, prefix, required = [], scope = {}, defaults = {}, sort = { createdAt: -1 }, beforeCreate, onCreated }) {
  const hasCommunityField = Boolean(Model.schema.path('communityId') && Model.modelName !== 'Community');
  return {
    list: asyncHandler(async (req, res) => ok(res, await Model.find(resourceFilter(req.user, scope, hasCommunityField)).sort(sort).lean())),
    get: asyncHandler(async (req, res) => {
      const record = await Model.findOne({ [idField]: req.params.id, ...resourceFilter(req.user, scope, hasCommunityField) }).lean();
      if (!record) throw new AppError(404, 'Record not found.');
      ok(res, record);
    }),
    create: asyncHandler(async (req, res) => {
      let body = { ...req.body };
      if (['BLOCK_SUB_ADMIN', 'SECURITY'].includes(req.user.role) && Model.schema.path(scope.blockField || 'blockId')) {
        body[scope.blockField || 'blockId'] = req.user.blockId;
      }
      if (req.user.role === 'BLOCK_SUB_ADMIN' && Model.modelName === 'Notice') body.targetType = 'Block';
      if (req.user.role === 'RESIDENT') {
        if (Model.schema.path(scope.residentField || 'residentId')) body[scope.residentField || 'residentId'] = req.user.userId;
        if (Model.schema.path(scope.blockField || 'blockId')) body[scope.blockField || 'blockId'] = req.user.blockId;
        if (Model.schema.path('apartmentId')) body.apartmentId = req.user.apartmentId;
      }
      await resolveAndValidateOwnership({ Model, body, user: req.user, scope });
      if (typeof beforeCreate === 'function') {
        body = await beforeCreate(body, req);
      } else {
        requireFields(body, required);
      }
      const publicId = await nextPublicId(Model, idField, prefix);
      const record = await Model.create({
        ...defaults,
        ...body,
        [idField]: publicId,
        createdBy: body.createdBy || req.user.userId,
        uploadedBy: body.uploadedBy || req.user.userId,
        lastUpdatedBy: body.lastUpdatedBy || req.user.userId,
      });
      await writeAudit({
        action: `${Model.modelName.toUpperCase()}_CREATED`,
        entityType: Model.modelName,
        entityId: publicId,
        actorId: req.user.userId,
        communityId: record.communityId || req.user.communityId || null,
        blockId: record.blockId || null,
        message: `${Model.modelName} ${publicId} created.`,
      });
      if (typeof onCreated === 'function') await onCreated(record, req);
      created(res, record);
    }),
    update: asyncHandler(async (req, res) => {
      const existing = await Model.findOne({ [idField]: req.params.id, ...resourceFilter(req.user, scope, hasCommunityField) }).lean();
      if (!existing) throw new AppError(404, 'Record not found.');
      const body = { ...req.body };
      delete body[idField];
      if (req.user.role !== 'MAIN_ADMIN') {
        delete body.communityId;
        delete body.blockId;
        delete body.residentId;
      }
      await resolveAndValidateOwnership({ Model, body, user: req.user, scope, existingRecord: existing });
      const record = await Model.findOneAndUpdate(
        { [idField]: req.params.id, ...resourceFilter(req.user, scope, hasCommunityField) },
        { ...body, lastUpdatedBy: req.user.userId },
        { new: true, runValidators: true }
      );
      if (!record) throw new AppError(404, 'Record not found.');
      await writeAudit({
        action: `${Model.modelName.toUpperCase()}_UPDATED`,
        entityType: Model.modelName,
        entityId: req.params.id,
        actorId: req.user.userId,
        communityId: record.communityId || req.user.communityId || null,
        blockId: record.blockId || null,
        message: `${Model.modelName} ${req.params.id} updated.`,
      });
      ok(res, record);
    }),
    remove: asyncHandler(async (req, res) => {
      const record = await Model.findOneAndDelete({ [idField]: req.params.id, ...resourceFilter(req.user, scope, hasCommunityField) });
      if (!record) throw new AppError(404, 'Record not found.');
      await writeAudit({
        action: `${Model.modelName.toUpperCase()}_DELETED`,
        entityType: Model.modelName,
        entityId: req.params.id,
        actorId: req.user.userId,
        communityId: record.communityId || req.user.communityId || null,
        blockId: record.blockId || null,
        message: `${Model.modelName} ${req.params.id} deleted.`,
      });
      ok(res, { id: req.params.id, deleted: true });
    }),
  };
}
