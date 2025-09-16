const { MongoClient, ReadPreference } = require('mongodb');

class MongoDB_ShardedClusterReplication {
  constructor(connectionString, options = {}) {
    this.connectionString = connectionString;
    this.options = {
      useUnifiedTopology: true,
      readPreference: ReadPreference.SECONDARY_PREFERRED,
      maxPoolSize: 50,
      minPoolSize: 5,
      maxIdleTimeMS: 30000,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
      ...options
    };
    this.client = null;
    this.db = null;
  }

  async connect() {
    try {
      this.client = new MongoClient(this.connectionString, this.options);
      await this.client.connect();
      this.db = this.client.db();
      
      console.log('Connected to MongoDB sharded cluster');
      await this.setupSharding();
      return this.db;
    } catch (error) {
      console.error('MongoDB connection error:', error);
      throw error;
    }
  }

  async setupSharding() {
    try {
      // Enable sharding on database
      await this.client.db('admin').command({
        enableSharding: this.db.databaseName
      });

      // Setup shard keys for collections
      const collections = ['users', 'orders', 'products', 'analytics'];
      
      for (const collection of collections) {
        await this.setupCollectionSharding(collection);
      }
    } catch (error) {
      console.warn('Sharding setup warning:', error.message);
    }
  }

  async setupCollectionSharding(collectionName) {
    const shardKeys = {
      users: { userId: 1 },
      orders: { customerId: 1, orderDate: 1 },
      products: { categoryId: 1, productId: 1 },
      analytics: { timestamp: 1, userId: 1 }
    };

    try {
      await this.client.db('admin').command({
        shardCollection: `${this.db.databaseName}.${collectionName}`,
        key: shardKeys[collectionName] || { _id: 1 }
      });
    } catch (error) {
      console.warn(`Shard setup for ${collectionName}:`, error.message);
    }
  }

  async findWithShardHint(collection, query, shardKey) {
    return await this.db.collection(collection)
      .find(query)
      .hint(shardKey)
      .toArray();
  }

  async aggregateAcrossShards(collection, pipeline) {
    return await this.db.collection(collection)
      .aggregate(pipeline, { allowDiskUse: true })
      .toArray();
  }

  async getShardDistribution(collection) {
    return await this.client.db('config')
      .collection('chunks')
      .aggregate([
        { $match: { ns: `${this.db.databaseName}.${collection}` } },
        { $group: { _id: '$shard', count: { $sum: 1 } } }
      ])
      .toArray();
  }

  async balanceShards() {
    try {
      await this.client.db('admin').command({ balancerStart: 1 });
      console.log('Shard balancer started');
    } catch (error) {
      console.error('Balancer start error:', error);
    }
  }

  async disconnect() {
    if (this.client) {
      await this.client.close();
    }
  }
}

module.exports = MongoDB_ShardedClusterReplication;
