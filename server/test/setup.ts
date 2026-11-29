// Runs before each test file is imported: configure env first, because
// config/env.ts reads process.env once at import time.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret-xx';
process.env.SITE_URL = 'https://biofarm.test';
process.env.DISABLE_SCHEDULER = '1';
process.env.SEED_ON_EMPTY = '0';
process.env.EMAIL_PROVIDER = 'log';
process.env.CLOUDINARY_URL = '';
process.env.CROP_VISION_API_KEY = '';
process.env.CRON_SECRET = 'cron-test-secret';
process.env.MONGODB_DB = `t_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
process.env.MONGODB_URI = process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017';
