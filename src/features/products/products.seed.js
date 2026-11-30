const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const dotenv = require('dotenv');

// Load environment variables (path depth: 3 levels up to root of e-com-server)
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const Product = require('./products.model');

const BATCH_SIZE = 2500;

async function seedData() {
  const startTime = Date.now();
  const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/ecommerce';

  console.log('='.repeat(60));
  console.log('           ECOMMERCE PRODUCT DATA SEED SCRIPT             ');
  console.log('='.repeat(60));

  // 1. Locate dataset file
  const datasetPath = path.resolve(__dirname, '../../../flipkart_fashion_products_dataset.json');
  if (!fs.existsSync(datasetPath)) {
    console.error(`[Error] Dataset file not found at: ${datasetPath}`);
    process.exit(1);
  }

  console.log(`[1/5] Loading JSON dataset from:\n      ${datasetPath}`);
  const rawData = fs.readFileSync(datasetPath, 'utf8');
  const products = JSON.parse(rawData);
  const totalCount = products.length;
  console.log(`[1/5] Successfully parsed ${totalCount.toLocaleString()} products from JSON file.`);

  // 2. Connect to MongoDB
  console.log(`[2/5] Connecting to MongoDB at:\n      ${mongoUri}`);
  await mongoose.connect(mongoUri);
  console.log('[2/5] Connected to MongoDB successfully.');

  try {
    // 3. Clear existing collection
    console.log('[3/5] Clearing existing products collection...');
    const deleteResult = await Product.deleteMany({});
    console.log(`[3/5] Deleted ${deleteResult.deletedCount.toLocaleString()} existing documents.`);

    // 4. Batch insert
    console.log(`[4/5] Inserting ${totalCount.toLocaleString()} products in batches of ${BATCH_SIZE}...`);
    let insertedCount = 0;
    const totalBatches = Math.ceil(totalCount / BATCH_SIZE);

    for (let i = 0; i < totalCount; i += BATCH_SIZE) {
      const batch = products.slice(i, i + BATCH_SIZE);
      const batchNum = Math.floor(i / BATCH_SIZE) + 1;
      
      await Product.insertMany(batch, { ordered: false });
      insertedCount += batch.length;
      
      const percent = ((insertedCount / totalCount) * 100).toFixed(1);
      console.log(`      Batch ${batchNum}/${totalBatches} inserted (${insertedCount.toLocaleString()}/${totalCount.toLocaleString()} - ${percent}%)`);
    }

    // 5. Ensure indexes
    console.log('[5/5] Ensuring database indexes...');
    await Product.syncIndexes();
    console.log('[5/5] Indexes created successfully.');

    // Verification
    const countInDb = await Product.countDocuments();
    const durationSec = ((Date.now() - startTime) / 1000).toFixed(2);

    console.log('='.repeat(60));
    console.log('                 SEEDING COMPLETED                         ');
    console.log('='.repeat(60));
    console.log(`Total records in JSON:     ${totalCount.toLocaleString()}`);
    console.log(`Total records in MongoDB:  ${countInDb.toLocaleString()}`);
    console.log(`Elapsed time:              ${durationSec}s`);
    console.log('='.repeat(60));
  } catch (error) {
    console.error(`[Error] Seeding failed: ${error.message}`);
    process.exit(1);
  } finally {
    await mongoose.connection.close();
    console.log('[Database] MongoDB connection closed.');
  }
}

seedData();
