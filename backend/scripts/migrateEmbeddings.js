import dotenv from 'dotenv';
import { connectDatabase } from '../src/config/db.js';
import {
  inspectEmbeddingMigrationStatus,
  migrateLegacyEmbeddings,
} from '../src/services/embeddingMigrationService.js';

dotenv.config();

async function main() {
  const args = new Set(process.argv.slice(2));
  const dryRun = args.has('--dry-run');
  const allowRemote = args.has('--allow-remote');

  const uri = process.env.MONGODB_URI || '';
  if (!uri) {
    console.error('MONGODB_URI is required.');
    process.exit(1);
  }
  const isLocalUri = /^mongodb:\/\/(127\.0\.0\.1|localhost)/i.test(uri);
  if (!isLocalUri && !allowRemote && !dryRun) {
    console.error(
      'Refusing to mutate a non-local MongoDB database without --allow-remote (or use --dry-run to inspect).'
    );
    process.exit(2);
  }

  await connectDatabase();
  const statusBefore = await inspectEmbeddingMigrationStatus();
  console.log('Embedding status before migration:', JSON.stringify(statusBefore, null, 2));

  const result = await migrateLegacyEmbeddings({ dryRun });
  console.log('Migration result:', JSON.stringify(result, null, 2));
  process.exit(0);
}

main().catch((err) => {
  console.error('Migration failed:', err.message);
  process.exit(1);
});
