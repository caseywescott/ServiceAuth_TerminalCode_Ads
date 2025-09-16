const jwt = require('jsonwebtoken');
const crypto = require('crypto');

class JWTSignatureVerificationService {
  constructor(secretKey, algorithm = 'HS256') {
    this.secretKey = secretKey;
    this.algorithm = algorithm;
  }

  generateToken(payload, expiresIn = '24h') {
    return jwt.sign(payload, this.secretKey, {
      algorithm: this.algorithm,
      expiresIn: expiresIn
    });
  }

  verifyToken(token) {
    try {
      return jwt.verify(token, this.secretKey, {
        algorithms: [this.algorithm]
      });
    } catch (error) {
      throw new Error(`JWT verification failed: ${error.message}`);
    }
  }

  refreshToken(token) {
    const decoded = this.verifyToken(token);
    delete decoded.iat;
    delete decoded.exp;
    return this.generateToken(decoded);
  }

  validateSignature(token) {
    const parts = token.split('.');
    if (parts.length !== 3) {
      return false;
    }

    const header = parts[0];
    const payload = parts[1];
    const signature = parts[2];

    const expectedSignature = crypto
      .createHmac('sha256', this.secretKey)
      .update(`${header}.${payload}`)
      .digest('base64url');

    return signature === expectedSignature;
  }
}

module.exports = JWTSignatureVerificationService;
