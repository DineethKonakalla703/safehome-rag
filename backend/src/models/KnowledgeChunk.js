import mongoose from 'mongoose';

const schema = new mongoose.Schema(
  {
    chunkId: { type: String, required: true, unique: true },
    documentId: { type: String, required: true, index: true },
    chunkIndex: { type: Number, required: true },
    content: { type: String, required: true },
    chunkHash: { type: String, default: '' },
    tokenCount: { type: Number, default: 0 },
    embedding: { type: [Number], default: [] },
    embeddingModel: { type: String, default: '' },
    embeddingDimension: { type: Number, default: 0 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    sourceTitle: String,
    sourceType: String,
    communityId: { type: String, default: null, index: true },
    blockId: { type: String, default: null, index: true },
    allowedRoles: { type: [String], default: [] },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false }
);

schema.index({ documentId: 1, chunkIndex: 1 });
schema.index({ communityId: 1, blockId: 1 });

export default mongoose.model('KnowledgeChunk', schema);
