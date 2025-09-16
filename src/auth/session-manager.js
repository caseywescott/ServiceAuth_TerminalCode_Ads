const session = require('express-session');
const RedisStore = require('connect-redis')(session);

class SessionTimeoutManagementSystem {
  constructor(redisClient, options = {}) {
    this.redisClient = redisClient;
    this.defaultTimeout = options.timeout || 30 * 60 * 1000; // 30 minutes
    this.warningTime = options.warningTime || 5 * 60 * 1000; // 5 minutes
    this.activeSessions = new Map();
  }

  createSessionStore() {
    return new RedisStore({
      client: this.redisClient,
      ttl: this.defaultTimeout / 1000
    });
  }

  middleware() {
    return session({
      store: this.createSessionStore(),
      secret: process.env.SESSION_SECRET,
      resave: false,
      saveUninitialized: false,
      rolling: true,
      cookie: {
        maxAge: this.defaultTimeout,
        secure: process.env.NODE_ENV === 'production',
        httpOnly: true
      }
    });
  }

  trackActivity(sessionId, userId) {
    this.activeSessions.set(sessionId, {
      userId,
      lastActivity: new Date(),
      warningIssued: false
    });
  }

  checkSessionTimeout(sessionId) {
    const session = this.activeSessions.get(sessionId);
    if (!session) return { expired: true };

    const now = new Date();
    const timeSinceActivity = now - session.lastActivity;

    if (timeSinceActivity > this.defaultTimeout) {
      this.activeSessions.delete(sessionId);
      return { expired: true };
    }

    if (timeSinceActivity > (this.defaultTimeout - this.warningTime) && !session.warningIssued) {
      session.warningIssued = true;
      return { warning: true, timeRemaining: this.defaultTimeout - timeSinceActivity };
    }

    return { active: true };
  }

  extendSession(sessionId) {
    const session = this.activeSessions.get(sessionId);
    if (session) {
      session.lastActivity = new Date();
      session.warningIssued = false;
      return true;
    }
    return false;
  }

  invalidateSession(sessionId) {
    this.activeSessions.delete(sessionId);
    return this.redisClient.del(`sess:${sessionId}`);
  }
}

module.exports = SessionTimeoutManagementSystem;
