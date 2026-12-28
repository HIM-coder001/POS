const mongoose = require('mongoose');

async function withTransaction(work) {
  const session = await mongoose.startSession();
  try {
    if (typeof session.withTransaction === 'function') {
      let result;
      await session.withTransaction(async () => {
        result = await work(session);
      });
      return result;
    }

    session.startTransaction();
    try {
      const result = await work(session);
      await session.commitTransaction();
      return result;
    } catch (error) {
      if (typeof session.abortTransaction === 'function') {
        await session.abortTransaction();
      }
      throw error;
    }
  } finally {
    if (typeof session.endSession === 'function') {
      await session.endSession();
    }
  }
}

module.exports = { withTransaction };
