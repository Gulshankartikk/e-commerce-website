import mongoose from 'mongoose';

let connectPromise = null;
let listenersBound = false;
let hasConnectedOnce = false;

function bindConnectionListeners() {
  if (listenersBound) return;
  listenersBound = true;

  mongoose.connection.on('connected', () => {
    hasConnectedOnce = true;
  });

  mongoose.connection.on('disconnected', () => {
    connectPromise = null;
    if (hasConnectedOnce) {
      console.warn('⚠️ MongoDB disconnected. Next query will automatically reconnect.');
    }
  });

  mongoose.connection.on('error', (err) => {
    connectPromise = null;
    console.error('⚠️ MongoDB connection error:', err.message);
  });
}

/**
 * Connect to MongoDB. Supports MONGODB_URI or MONGO_URI for Atlas and local dev.
 * Automatically resets stale promises if the connection drops (e.g. after laptop sleep/restart).
 */
export const connectDB = async () => {
  bindConnectionListeners();

  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  // If not currently connecting (state 2), clear any stale resolved/rejected promise
  if (mongoose.connection.readyState !== 2) {
    connectPromise = null;
  }

  if (connectPromise) {
    return connectPromise;
  }

  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!uri) {
    const err = new Error('MONGODB_URI (or MONGO_URI) is not set.');
    console.error('❌ MONGODB_URI (or MONGO_URI) is not set.');
    console.error('   Please provide a connection string in environment settings or backend/.env, e.g.:');
    console.error('   MONGODB_URI=mongodb+srv://<user>:<password>@cluster0.mongodb.net/flashshop?retryWrites=true&w=majority');
    throw err;
  }

  connectPromise = mongoose
    .connect(uri, {
      maxPoolSize: 10,
      minPoolSize: 2,
      serverSelectionTimeoutMS: 30000,
      socketTimeoutMS: 120000,
      heartbeatFrequencyMS: 10000,
    })
    .then((conn) => {
      console.log(`✅ MongoDB connected: ${conn.connection.host}`);
      return conn.connection;
    })
    .catch((err) => {
      connectPromise = null;
      console.error(`❌ MongoDB connection error: ${err.message}`);
      console.error('   Please verify MongoDB Atlas credentials, network IP whitelist (0.0.0.0/0), or local service.');
      throw err;
    });

  return connectPromise;
};
