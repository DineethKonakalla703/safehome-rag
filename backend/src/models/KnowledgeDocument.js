import mongoose from 'mongoose';

const schema = new mongoose.Schema(
  {
    documentId: { type: String, required: true, unique: true },
    title: { type: String, required: true },
    type: { type: String, required: true },
    category: { type: String, default: 'General' },
    content: { type: String, required: true },
    contentHash: { type: String, default: '' },
    fileUrl: { type: String, default: '' },
    relatedEntityType: { type: String, default: null },
    relatedEntityId: { type: String, default: null },
    communityId: { type: String, default: null, index: true },
    blockId: { type: String, default: null, index: true },
    allowedRoles: { type: [String], default: [] },
    uploadedBy: { type: String, required: true },
    indexingStatus: { type: String, enum: ['PENDING', 'INDEXED', 'FAILED'], default: 'PENDING' },
    indexingError: { type: String, default: null },
    indexedAt: Date,
    chunkCount: { type: Number, default: 0 },
    embeddingModel: { type: String, default: 'Xenova/all-MiniLM-L6-v2' },
    embeddingDimension: { type: Number, default: 384 },
  },
  { timestamps: true, versionKey: false }
);

export default mongoose.model('KnowledgeDocument', schema);
