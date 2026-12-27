require('dotenv').config();

const mongoose = require('mongoose');
const User = require('../models/User');
const connectDB = require('../config/db');

const seedEmails = [
  'admin@retailedge.co.ke',
  'manager@retailedge.co.ke',
  'cashier@retailedge.co.ke',
  'josekamaemaina2005@gmail.com',
];

async function markSeedUsersSetupComplete() {
  if (process.env.NODE_ENV === 'production') {
    console.error('Refusing to update demo accounts in production.');
    process.exit(1);
  }

  await connectDB();
  try {
    const result = await User.updateMany(
      { email: { $in: seedEmails } },
      { $set: { setupComplete: true } }
    );
    console.log(`Marked ${result.modifiedCount} seeded account(s) as setup complete.`);
  } finally {
    await mongoose.disconnect();
  }
}

markSeedUsersSetupComplete().catch((error) => {
  console.error('Could not update seeded accounts:', error.message);
  process.exit(1);
});