const speakeasy = require('speakeasy');
const QRCode = require('qrcode');

class MultiFactorAuthenticationHandler {
  constructor() {
    this.pendingVerifications = new Map();
  }

  generateSecret(user) {
    const secret = speakeasy.generateSecret({
      name: `Enterprise Platform (${user.email})`,
      issuer: 'Enterprise Platform'
    });

    return {
      secret: secret.base32,
      qrCode: secret.otpauth_url
    };
  }

  async generateQRCode(otpauth_url) {
    try {
      return await QRCode.toDataURL(otpauth_url);
    } catch (error) {
      throw new Error(`QR Code generation failed: ${error.message}`);
    }
  }

  verifyToken(secret, token) {
    return speakeasy.totp.verify({
      secret: secret,
      encoding: 'base32',
      token: token,
      window: 1
    });
  }

  async initiateVerification(userId, method = 'totp') {
    const verificationId = this.generateVerificationId();
    
    this.pendingVerifications.set(verificationId, {
      userId,
      method,
      attempts: 0,
      createdAt: new Date()
    });

    return verificationId;
  }

  generateVerificationId() {
    return require('crypto').randomBytes(16).toString('hex');
  }

  cleanupExpiredVerifications() {
    const now = new Date();
    const expiration = 5 * 60 * 1000; // 5 minutes

    for (const [id, verification] of this.pendingVerifications) {
      if (now - verification.createdAt > expiration) {
        this.pendingVerifications.delete(id);
      }
    }
  }
}

module.exports = MultiFactorAuthenticationHandler;
