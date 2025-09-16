class ServiceMeshCircuitBreakerPattern {
  constructor(options = {}) {
    this.failureThreshold = options.failureThreshold || 5;
    this.recoveryTimeout = options.recoveryTimeout || 60000; // 1 minute
    this.monitoringPeriod = options.monitoringPeriod || 10000; // 10 seconds
    this.halfOpenMaxCalls = options.halfOpenMaxCalls || 3;
    
    this.state = 'CLOSED'; // CLOSED, OPEN, HALF_OPEN
    this.failureCount = 0;
    this.lastFailureTime = null;
    this.halfOpenCalls = 0;
    this.stats = {
      totalRequests: 0,
      successfulRequests: 0,
      failedRequests: 0,
      circuitOpenEvents: 0
    };
  }

  async execute(serviceCall, fallback = null) {
    this.stats.totalRequests++;

    if (this.state === 'OPEN') {
      if (this.shouldAttemptReset()) {
        this.state = 'HALF_OPEN';
        this.halfOpenCalls = 0;
        console.log('Circuit breaker: Transitioning to HALF_OPEN state');
      } else {
        console.log('Circuit breaker: OPEN - executing fallback');
        return fallback ? await fallback() : this.getDefaultFallback();
      }
    }

    if (this.state === 'HALF_OPEN' && this.halfOpenCalls >= this.halfOpenMaxCalls) {
      console.log('Circuit breaker: HALF_OPEN max calls reached - executing fallback');
      return fallback ? await fallback() : this.getDefaultFallback();
    }

    try {
      const result = await serviceCall();
      this.onSuccess();
      return result;
    } catch (error) {
      this.onFailure();
      
      if (this.state === 'OPEN' || (fallback && this.state === 'HALF_OPEN')) {
        return fallback ? await fallback() : this.getDefaultFallback();
      }
      
      throw error;
    }
  }

  onSuccess() {
    this.stats.successfulRequests++;
    this.failureCount = 0;
    
    if (this.state === 'HALF_OPEN') {
      this.halfOpenCalls++;
      if (this.halfOpenCalls >= this.halfOpenMaxCalls) {
        this.state = 'CLOSED';
        console.log('Circuit breaker: Transitioning to CLOSED state');
      }
    }
  }

  onFailure() {
    this.stats.failedRequests++;
    this.failureCount++;
    this.lastFailureTime = Date.now();
    
    if (this.state === 'HALF_OPEN') {
      this.state = 'OPEN';
      this.stats.circuitOpenEvents++;
      console.log('Circuit breaker: HALF_OPEN failed - transitioning to OPEN state');
    } else if (this.state === 'CLOSED' && this.failureCount >= this.failureThreshold) {
      this.state = 'OPEN';
      this.stats.circuitOpenEvents++;
      console.log(`Circuit breaker: OPEN - failure threshold (${this.failureThreshold}) reached`);
    }
  }

  shouldAttemptReset() {
    return this.lastFailureTime && 
           (Date.now() - this.lastFailureTime) >= this.recoveryTimeout;
  }

  getDefaultFallback() {
    return {
      error: 'Service temporarily unavailable',
      circuitBreakerState: this.state,
      fallback: true
    };
  }

  getState() {
    return {
      state: this.state,
      failureCount: this.failureCount,
      stats: this.stats,
      lastFailureTime: this.lastFailureTime
    };
  }

  reset() {
    this.state = 'CLOSED';
    this.failureCount = 0;
    this.lastFailureTime = null;
    this.halfOpenCalls = 0;
    console.log('Circuit breaker: Manually reset to CLOSED state');
  }

  getHealthMetrics() {
    const uptime = this.stats.totalRequests > 0 ? 
      (this.stats.successfulRequests / this.stats.totalRequests) * 100 : 100;
    
    return {
      state: this.state,
      uptime: `${uptime.toFixed(2)}%`,
      totalRequests: this.stats.totalRequests,
      successRate: this.stats.totalRequests > 0 ? 
        `${((this.stats.successfulRequests / this.stats.totalRequests) * 100).toFixed(2)}%` : '0%',
      circuitOpenEvents: this.stats.circuitOpenEvents,
      isHealthy: this.state === 'CLOSED' && uptime > 95
    };
  }
}

module.exports = ServiceMeshCircuitBreakerPattern;
