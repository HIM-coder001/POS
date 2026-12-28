const mongoose = require('mongoose');
const { getMongoUri } = require('./env');
const logger = require('../utils/logger');

let topologyType = 'Unknown';

function getTopologyInfo() {
  const type = mongoose.connection?.client?.topology?.description?.type || topologyType;
  const isStandalone = type === 'Single';
  return { type, replicaSet: !isStandalone && type !== 'Unknown', standalone: isStandalone };
}

async function checkTopology() {
  try {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    if (hello && typeof hello.msg !== 'undefined' && hello.msg !== 'isdbgrid') {
      topologyType = hello.setName ? 'ReplicaSetWithPrimary' : 'Single';
    }
  } catch (err) {
    logger.warn('Could not inspect MongoDB topology', { error: err.message });
  }
  const info = getTopologyInfo();
  if (info.standalone) {
    logger.warn('MongoDB is running as a STANDALONE node. Checkout/refund transactions require a replica set (or mongos). Start mongod with --replSet rs0 and initiate it before running a live store.', { topology: info.type });
  }
  return info;
}

const connectDB = async () => {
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
  logger.info(`MongoDB connected: ${conn.connection.host} db=${conn.connection.name}`);
  await checkTopology();
  return conn;
};

module.exports = connectDB;
module.exports.getTopologyInfo = getTopologyInfo;
