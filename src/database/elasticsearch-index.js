const { Client } = require('@elastic/elasticsearch');

class ElasticSearch_IndexMappingValidation {
  constructor(config = {}) {
    this.client = new Client({
      node: config.node || 'http://localhost:9200',
      auth: config.auth,
      ssl: config.ssl,
      requestTimeout: config.requestTimeout || 30000,
      maxRetries: config.maxRetries || 3,
      resurrectStrategy: 'ping'
    });

    this.indexMappings = {
      users: {
        properties: {
          userId: { type: 'keyword' },
          email: { type: 'keyword' },
          name: { type: 'text', analyzer: 'standard' },
          createdAt: { type: 'date' },
          profile: {
            properties: {
              bio: { type: 'text' },
              location: { type: 'geo_point' },
              preferences: { type: 'nested' }
            }
          }
        }
      },
      products: {
        properties: {
          productId: { type: 'keyword' },
          name: { type: 'text', analyzer: 'standard' },
          description: { type: 'text' },
          price: { type: 'double' },
          category: { type: 'keyword' },
          tags: { type: 'keyword' },
          createdAt: { type: 'date' },
          inStock: { type: 'boolean' }
        }
      },
      analytics: {
        properties: {
          eventId: { type: 'keyword' },
          userId: { type: 'keyword' },
          eventType: { type: 'keyword' },
          timestamp: { type: 'date' },
          metadata: { type: 'object', enabled: false },
          sessionId: { type: 'keyword' },
          userAgent: { type: 'text', index: false }
        }
      }
    };
  }

  async createIndex(indexName, mapping = null) {
    try {
      const indexMapping = mapping || this.indexMappings[indexName];
      
      const response = await this.client.indices.create({
        index: indexName,
        body: {
          mappings: indexMapping,
          settings: {
            number_of_shards: 3,
            number_of_replicas: 1,
            analysis: {
              analyzer: {
                custom_text_analyzer: {
                  type: 'custom',
                  tokenizer: 'standard',
                  filter: ['lowercase', 'stop', 'snowball']
                }
              }
            }
          }
        }
      });

      console.log(`Index ${indexName} created successfully`);
      return response;
    } catch (error) {
      if (error.meta && error.meta.statusCode === 400) {
        console.log(`Index ${indexName} already exists`);
        return { acknowledged: true };
      }
      console.error(`Error creating index ${indexName}:`, error);
      throw error;
    }
  }

  async validateMapping(indexName, document) {
    try {
      const mapping = await this.client.indices.getMapping({
        index: indexName
      });

      const indexMapping = mapping.body[indexName].mappings.properties;
      return this.validateDocumentAgainstMapping(document, indexMapping);
    } catch (error) {
      console.error(`Error validating mapping for ${indexName}:`, error);
      return { valid: false, errors: [error.message] };
    }
  }

  validateDocumentAgainstMapping(document, mapping, path = '') {
    const errors = [];

    for (const [field, value] of Object.entries(document)) {
      const fieldPath = path ? `${path}.${field}` : field;
      const fieldMapping = mapping[field];

      if (!fieldMapping) {
        errors.push(`Field ${fieldPath} not defined in mapping`);
        continue;
      }

      const fieldType = fieldMapping.type;
      const actualType = this.getValueType(value);

      if (!this.isTypeCompatible(actualType, fieldType)) {
        errors.push(`Field ${fieldPath} type mismatch: expected ${fieldType}, got ${actualType}`);
      }

      if (fieldMapping.properties && typeof value === 'object' && value !== null) {
        const nestedValidation = this.validateDocumentAgainstMapping(
          value, 
          fieldMapping.properties, 
          fieldPath
        );
        errors.push(...nestedValidation.errors);
      }
    }

    return {
      valid: errors.length === 0,
      errors
    };
  }

  getValueType(value) {
    if (value === null) return 'null';
    if (Array.isArray(value)) return 'array';
    if (typeof value === 'object') return 'object';
    if (typeof value === 'string') {
      if (/^\d{4}-\d{2}-\d{2}/.test(value)) return 'date';
      return 'text';
    }
    if (typeof value === 'number') {
      return Number.isInteger(value) ? 'long' : 'double';
    }
    if (typeof value === 'boolean') return 'boolean';
    return 'unknown';
  }

  isTypeCompatible(actualType, expectedType) {
    const typeMap = {
      'text': ['string', 'text'],
      'keyword': ['string', 'text'],
      'long': ['number', 'long', 'integer'],
      'double': ['number', 'double', 'float', 'long', 'integer'],
      'boolean': ['boolean'],
      'date': ['string', 'date'],
      'object': ['object'],
      'nested': ['object', 'array']
    };

    return typeMap[expectedType]?.includes(actualType) || false;
  }

  async indexDocument(indexName, document, documentId = null) {
    try {
      const validation = await this.validateMapping(indexName, document);
      
      if (!validation.valid) {
        throw new Error(`Document validation failed: ${validation.errors.join(', ')}`);
      }

      const params = {
        index: indexName,
        body: document
      };

      if (documentId) {
        params.id = documentId;
      }

      return await this.client.index(params);
    } catch (error) {
      console.error(`Error indexing document:`, error);
      throw error;
    }
  }

  async search(indexName, query) {
    try {
      return await this.client.search({
        index: indexName,
        body: query
      });
    } catch (error) {
      console.error(`Search error:`, error);
      throw error;
    }
  }

  async deleteIndex(indexName) {
    try {
      return await this.client.indices.delete({
        index: indexName
      });
    } catch (error) {
      console.error(`Error deleting index ${indexName}:`, error);
      throw error;
    }
  }
}

module.exports = ElasticSearch_IndexMappingValidation;
