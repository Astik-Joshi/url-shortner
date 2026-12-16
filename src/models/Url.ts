import mongoose from 'mongoose';

// Use a simple counter-based approach for generating unique short codes
// We'll use Redis INCR for this instead

const urlSchema = new mongoose.Schema({
  originalUrl: {
    type: String,
    required: [true, 'Original URL is required'],
    trim: true
  },
  shortCode: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  userId: {
    type: String,
    ref: 'User',
    default: null
  },
  customAlias: {
    type: String,
    sparse: true,
    unique: true,
    index: true
  },
  expiresAt: {
    type: Date,
    default: null,
    index: true
  },
  clickCount: {
    type: Number,
    default: 0
  },
  clicksByDay: {
    type: Map,
    of: Number,
    default: new Map()
  },
  referrers: {
    type: Map,
    of: Number,
    default: new Map()
  },
  devices: {
    type: Map,
    of: Number,
    default: new Map()
  },
  browsers: {
    type: Map,
    of: Number,
    default: new Map()
  },
  countries: {
    type: Map,
    of: Number,
    default: new Map()
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

// Expiry is handled application-side in the URL resolver;
// we keep the field but do NOT use Mongo TTL auto-deletion so that
// expired URLs remain queryable for the explicit expiry check in resolveShortUrl.

// Compound index for analytics queries
urlSchema.index({ createdAt: -1, userId: 1 });

export default mongoose.model('Url', urlSchema);