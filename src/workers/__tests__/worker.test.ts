// Worker tests - test the UA parsing functions in isolation
import { extractDeviceFromUa, extractBrowserFromUa } from '../index';

describe('Analytics Worker - UA Parsing', () => {
  describe('extractDeviceFromUa', () => {
    it('should identify mobile devices', () => {
      expect(extractDeviceFromUa('Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X)')).toBe('mobile');
      expect(extractDeviceFromUa('Mozilla/5.0 (Linux; Android 12; Pixel 6)')).toBe('mobile');
      expect(extractDeviceFromUa('mobile safari')).toBe('mobile');
    });

    it('should identify tablets', () => {
      expect(extractDeviceFromUa('Mozilla/5.0 (iPad; CPU OS 15_0 like Mac OS X)')).toBe('tablet');
      expect(extractDeviceFromUa('tablet browser')).toBe('tablet');
    });

    it('should identify bots', () => {
      expect(extractDeviceFromUa('Mozilla/5.0 (compatible; Googlebot/2.1)')).toBe('bot');
      expect(extractDeviceFromUa('spider')).toBe('bot');
      expect(extractDeviceFromUa('crawler')).toBe('bot');
    });

    it('should default to desktop', () => {
      expect(extractDeviceFromUa('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('desktop');
      expect(extractDeviceFromUa('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('desktop');
      expect(extractDeviceFromUa('unknown agent')).toBe('desktop');
    });
  });

  describe('extractBrowserFromUa', () => {
    it('should identify Chrome', () => {
      expect(extractBrowserFromUa('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/120.0.0.0')).toBe('chrome');
      expect(extractBrowserFromUa('Edg/120.0.0.0')).toBe('chrome'); // Edge uses Chrome UA
    });

    it('should identify Firefox', () => {
      expect(extractBrowserFromUa('Mozilla/5.0 (Windows NT 10.0; rv:121.0) Gecko/20100101 Firefox/121.0')).toBe('firefox');
    });

    it('should identify Safari', () => {
      expect(extractBrowserFromUa('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.1 Safari/605.1.15')).toBe('safari');
    });

    it('should identify Opera', () => {
      expect(extractBrowserFromUa('Opera/9.80 (Windows NT 6.1) Presto/2.12.388 Version/12.18')).toBe('opera');
    });

    it('should identify IE', () => {
      expect(extractBrowserFromUa('Mozilla/5.0 (Windows NT 10.0; Trident/7.0; rv:11.0)')).toBe('ie');
      expect(extractBrowserFromUa('MSIE 10.0')).toBe('ie');
    });

    it('should default to unknown', () => {
      expect(extractBrowserFromUa('CustomBrowser/1.0')).toBe('unknown');
      expect(extractBrowserFromUa('')).toBe('unknown');
    });
  });
});