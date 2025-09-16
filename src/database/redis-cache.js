const Redis = require('ioredis');

class Redis_DistributedCachingLayer {
  constructor(config = {}) {
    this.config = {
      host: config.host || 'localhost',
      port: config.port || 6379,
      retryDelayOnFailover: 100,
      enableReadyCheck: true,
      maxRetriesPerRequest: 3,
      lazyConnect: true,
      ...config
    };

    this.redis = new Redis(this.config);
    this.setupEventHandlers();
  }

  setupEventHandlers() {
    this.redis.on('connect', () => {
      console.log('Connected to Redis cache');
    });

    this.redis.on('error', (error) => {
      console.error('Redis connection error:', error);
    });

    this.redis.on('ready', () => {
      console.log('Redis client ready');
    });
  }

  async set(key, value, ttl = 3600) {
    try {
      const serializedValue = JSON.stringify(value);
      return await this.redis.setex(key, ttl, serializedValue);
    } catch (error) {
      console.error('Redis SET error:', error);
      throw error;
    }
  }

  async get(key) {
    try {
      const value = await this.redis.get(key);
      return value ? JSON.parse(value) : null;
    } catch (error) {
      console.error('Redis GET error:', error);
      return null;
    }
  }

  async mget(keys) {
    try {
      const values = await this.redis.mget(keys);
      return values.map(value => value ? JSON.parse(value) : null);
    } catch (error) {
      console.error('Redis MGET error:', error);
      return [];
    }
  }

  async del(key) {
    try {
      return await this.redis.del(key);
    } catch (error) {
      console.error('Redis DEL error:', error);
      return 0;
    }
  }

  async exists(key) {
    try {
      return await this.redis.exists(key);
    } catch (error) {
      console.error('Redis EXISTS error:', error);
      return 0;
    }
  }

  async increment(key, amount = 1) {
    try {
      return await this.redis.incrby(key, amount);
    } catch (error) {
      console.error('Redis INCREMENT error:', error);
      throw error;
    }
  }

  async setHash(key, field, value) {
    try {
      return await this.redis.hset(key, field, JSON.stringify(value));
    } catch (error) {
      console.error('Redis HSET error:', error);
      throw error;
    }
  }

  async getHash(key, field) {
    try {
      const value = await this.redis.hget(key, field);
      return value ? JSON.parse(value) : null;
    } catch (error) {
      console.error('Redis HGET error:', error);
      return null;
    }
  }

  async getAllHash(key) {
    try {
      const hash = await this.redis.hgetall(key);
      const result = {};
      for (const [field, value] of Object.entries(hash)) {
        result[field] = JSON.parse(value);
      }
      return result;
    } catch (error) {
      console.error('Redis HGETALL error:', error);
      return {};
    }
  }

  async flushCache() {
    try {
      return await this.redis.flushdb();
    } catch (error) {
      console.error('Redis FLUSHDB error:', error);
      throw error;
    }
  }

  async getCacheStats() {
    try {
      const info = await this.redis.info('memory');
      const stats = {};
      
      info.split('\r\n').forEach(line => {
        const [key, value] = line.split(':');
        if (key && value) {
          stats[key] = value;
        }
      });
      
      return stats;
    } catch (error) {
      console.error('Redis stats error:', error);
      return {};
    }
  }

  async disconnect() {
    await this.redis.disconnect();
  }
}

module.exports = Redis_DistributedCachingLayer;
