import pino from 'pino';

const logger = pino({
  level: 'info',
  base: { name: 'url-shortner' },
});

export default logger;