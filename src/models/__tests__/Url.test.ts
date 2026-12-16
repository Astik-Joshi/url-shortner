import mongoose from 'mongoose';
import Url from '../Url';

describe('Url Model', () => {
  beforeAll(async () => {
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/url-shortner-test', {
      serverSelectionTimeoutMS: 5000,
    });
  });

  afterAll(async () => {
    await Url.deleteMany({});
    await mongoose.connection.close();
  });

  beforeEach(async () => {
    await Url.deleteMany({});
  });

  describe('Schema Validation', () => {
    it('should create a valid URL document', async () => {
      const url = new Url({
        originalUrl: 'https://example.com/test',
        shortCode: 'abc123',
        clickCount: 0,
        clicksByDay: {},
        referrers: {},
        devices: {},
        browsers: {},
        countries: {},
      });

      const saved = await url.save();
      expect(saved._id).toBeDefined();
      expect(saved.originalUrl).toBe('https://example.com/test');
      expect(saved.shortCode).toBe('abc123');
      expect(saved.clickCount).toBe(0);
      expect(saved.createdAt).toBeInstanceOf(Date);
    });

    it('should require originalUrl', async () => {
      const url = new Url({
        shortCode: 'abc123',
      });

      await expect(url.save()).rejects.toThrow(/Original URL is required/);
    });

    it('should require shortCode', async () => {
      const url = new Url({
        originalUrl: 'https://example.com/test',
      });

      await expect(url.save()).rejects.toThrow(/shortCode.*required/);
    });

    it('should enforce unique shortCode', async () => {
      const url1 = new Url({
        originalUrl: 'https://example.com/first',
        shortCode: 'duplicate',
        clickCount: 0,
        clicksByDay: {},
        referrers: {},
        devices: {},
        browsers: {},
        countries: {},
      });
      await url1.save();

      const url2 = new Url({
        originalUrl: 'https://example.com/second',
        shortCode: 'duplicate',
        clickCount: 0,
        clicksByDay: {},
        referrers: {},
        devices: {},
        browsers: {},
        countries: {},
      });

      await expect(url2.save()).rejects.toThrow(/duplicate key/);
    });

    it('should allow sparse unique customAlias when first', async () => {
      const url1 = new Url({
        originalUrl: 'https://example.com/first',
        shortCode: 'code1',
        customAlias: 'myalias',
        clickCount: 0,
        clicksByDay: {},
        referrers: {},
        devices: {},
        browsers: {},
        countries: {},
      });
      await url1.save();

      // Second URL without customAlias should work (sparse: first one wins)
      const url2 = new Url({
        originalUrl: 'https://example.com/second',
        shortCode: 'code2',
        clickCount: 0,
        clicksByDay: {},
        referrers: {},
        devices: {},
        browsers: {},
        countries: {},
      });
      await expect(url2.save()).resolves.toBeDefined();

      // Third URL with same customAlias should fail (second with same alias)
      const url3 = new Url({
        originalUrl: 'https://example.com/third',
        shortCode: 'code3',
        customAlias: 'myalias',
        clickCount: 0,
        clicksByDay: {},
        referrers: {},
        devices: {},
        browsers: {},
        countries: {},
      });
      await expect(url3.save()).rejects.toThrow(/duplicate key/);
    });

    it('should have default clickCount of 0', async () => {
      const url = new Url({
        originalUrl: 'https://example.com/test',
        shortCode: 'abc123',
      });

      const saved = await url.save();
      expect(saved.clickCount).toBe(0);
    });

    it('should have default empty analytics objects', async () => {
      const url = new Url({
        originalUrl: 'https://example.com/test',
        shortCode: 'abc123',
      });

      const saved = await url.save();
      // Analytics fields are Mongoose Maps - check .size, not Object.keys
      expect(saved.clicksByDay.size).toBe(0);
      expect(saved.referrers.size).toBe(0);
      expect(saved.devices.size).toBe(0);
      expect(saved.browsers.size).toBe(0);
      expect(saved.countries.size).toBe(0);
    });
  });

  describe('TTL Index (expiresAt)', () => {
    it('should set expiresAt when provided', async () => {
      const futureDate = new Date(Date.now() + 86400000); // 24 hours from now
      const url = new Url({
        originalUrl: 'https://example.com/test',
        shortCode: 'expire123',
        expiresAt: futureDate,
        clickCount: 0,
        clicksByDay: {},
        referrers: {},
        devices: {},
        browsers: {},
        countries: {},
      });

      const saved = await url.save();
      expect(saved.expiresAt).toEqual(futureDate);
    });

    it('should allow null expiresAt (no expiry)', async () => {
      const url = new Url({
        originalUrl: 'https://example.com/test',
        shortCode: 'noexpire123',
        expiresAt: null,
        clickCount: 0,
        clicksByDay: {},
        referrers: {},
        devices: {},
        browsers: {},
        countries: {},
      });

      const saved = await url.save();
      expect(saved.expiresAt).toBeNull();
    });
  });

  describe('Indexes', () => {
    it('should have index on shortCode', async () => {
      const indexes = await Url.collection.getIndexes();
      // Check for unique index on shortCode
      const shortCodeIndex = Object.keys(indexes).find(key =>
        key.includes('shortCode')
      );
      expect(shortCodeIndex).toBeDefined();
    });

    it('should have compound index on createdAt and userId', async () => {
      const indexes = await Url.collection.getIndexes();
      const compoundIndex = Object.keys(indexes).find(key =>
        key.includes('createdAt') && key.includes('userId')
      );
      expect(compoundIndex).toBeDefined();
    });
  });

  describe('Analytics Fields', () => {
    it('should increment clickCount and track analytics', async () => {
      const url = new Url({
        originalUrl: 'https://example.com/test',
        shortCode: 'analytics123',
        clickCount: 0,
        clicksByDay: {},
        referrers: {},
        devices: {},
        browsers: {},
        countries: {},
      });
      await url.save();

      // Simulate analytics updates - use simple keys without dots (Mongoose Map restriction)
      url.clickCount += 1;
      const today = new Date().toISOString().split('T')[0];
      url.clicksByDay.set(today, (url.clicksByDay.get(today) || 0) + 1);
      url.referrers.set('google', (url.referrers.get('google') || 0) + 1); // simplified key
      url.devices.set('mobile', (url.devices.get('mobile') || 0) + 1);
      url.browsers.set('chrome', (url.browsers.get('chrome') || 0) + 1);
      url.countries.set('US', (url.countries.get('US') || 0) + 1);

      await url.save();

      const updated = await Url.findOne({ shortCode: 'analytics123' });
      expect(updated!.clickCount).toBe(1);
      expect(updated!.clicksByDay.get(today)).toBe(1);
      expect(updated!.referrers.get('google')).toBe(1);
      expect(updated!.devices.get('mobile')).toBe(1);
      expect(updated!.browsers.get('chrome')).toBe(1);
      expect(updated!.countries.get('US')).toBe(1);
    });
  });
});