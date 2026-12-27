const mongoose = require('mongoose');
const { getMongoUri } = require('./env');

const connectDB = async () => {
  try {
    const mongoUri = getMongoUri();
    if (!mongoUri) {
      throw new Error('Mongo connection string is missing. Set MONGO_URI or MONGODB_URI in your environment.');
    }
    const conn = await mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: 10000,
      connectTimeoutMS: 10000,
      maxPoolSize: Number(process.env.MONGO_MAX_POOL_SIZE) || 50,
      minPoolSize: Number(process.env.MONGO_MIN_POOL_SIZE) || 5,
      maxIdleTimeMS: 60000,
    });
    console.log(`✅ MongoDB Connected: ${conn.connection.host}, DB: ${conn.connection.name}`);
  } catch (error) {
    console.error(`❌ MongoDB Error: ${error.message}`);
    process.exit(1);
  }
};

module.exports = connectDB;
