const DOMPurify = require('dompurify');
const { JSDOM } = require('jsdom');

class XSS_CrossSiteScriptingPrevention {
  constructor(options = {}) {
    this.window = new JSDOM('').window;
    this.DOMPurify = DOMPurify(this.window);
    
    this.config = {
      allowedTags: options.allowedTags || [
        'b', 'i', 'em', 'strong', 'u', 'p', 'br', 'span', 'div',
        'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li'
      ],
      allowedAttributes: options.allowedAttributes || {
        'a': ['href', 'title'],
        'img': ['src', 'alt', 'title'],
        '*': ['class', 'id']
      },
      forbiddenTags: options.forbiddenTags || [
        'script', 'object', 'embed', 'iframe', 'form', 'input',
        'textarea', 'select', 'button', 'link', 'meta', 'style'
      ],
      strictMode: options.strictMode || false
    };

    this.setupDOMPurifyConfig();
    this.xssPatterns = this.initializeXSSPatterns();
  }

  setupDOMPurifyConfig() {
    this.DOMPurify.setConfig({
      ALLOWED_TAGS: this.config.allowedTags,
      ALLOWED_ATTR: Object.values(this.config.allowedAttributes).flat(),
      FORBID_TAGS: this.config.forbiddenTags,
      FORBID_ATTR: ['onload', 'onerror', 'onclick', 'onmouseover', 'onfocus'],
      ALLOW_DATA_ATTR: false,
      ALLOW_UNKNOWN_PROTOCOLS: false,
      SANITIZE_DOM: true,
      KEEP_CONTENT: false
    });
  }

  initializeXSSPatterns() {
    return [
      // Script injection patterns
      /<script[^>]*>.*?<\/script>/gi,
      /javascript:/gi,
      /vbscript:/gi,
      /data:text\/html/gi,
      
      // Event handler patterns
      /on\w+\s*=/gi,
      /expression\s*\(/gi,
      /url\s*\(/gi,
      
      // HTML injection patterns
      /<iframe[^>]*>/gi,
      /<object[^>]*>/gi,
      /<embed[^>]*>/gi,
      /<form[^>]*>/gi,
      /<input[^>]*>/gi,
      
      // CSS injection patterns
      /@import/gi,
      /binding:/gi,
      /behavior:/gi,
      
      // Protocol injection
      /data:/gi,
      /blob:/gi,
      /filesystem:/gi
    ];
  }

  sanitizeHTML(html) {
    if (!html || typeof html !== 'string') {
      return '';
    }

    try {
      // First pass: DOMPurify sanitization
      let sanitized = this.DOMPurify.sanitize(html);
      
      // Second pass: Custom pattern matching
      if (this.config.strictMode) {
        sanitized = this.applyStrictSanitization(sanitized);
      }
      
      // Third pass: Additional validation
      sanitized = this.validateSanitizedContent(sanitized);
      
      return sanitized;
    } catch (error) {
      console.error('HTML sanitization error:', error);
      return '';
    }
  }

  applyStrictSanitization(content) {
    let sanitized = content;
    
    this.xssPatterns.forEach(pattern => {
      sanitized = sanitized.replace(pattern, '');
    });
    
    // Remove any remaining suspicious patterns
    sanitized = sanitized
      .replace(/&lt;script/gi, '')
      .replace(/&gt;/gi, '')
      .replace(/&#x3C;/gi, '')
      .replace(/&#x3E;/gi, '')
      .replace(/&#60;/gi, '')
      .replace(/&#62;/gi, '');
    
    return sanitized;
  }

  validateSanitizedContent(content) {
    // Check for remaining XSS vectors
    const dangerousPatterns = [
      'javascript:',
      'vbscript:',
      'data:text/html',
      'expression(',
      'url(',
      '@import'
    ];
    
    for (const pattern of dangerousPatterns) {
      if (content.toLowerCase().includes(pattern.toLowerCase())) {
        console.warn(`Dangerous pattern detected after sanitization: ${pattern}`);
        content = content.replace(new RegExp(pattern, 'gi'), '');
      }
    }
    
    return content;
  }

  sanitizeUserInput(input, context = 'general') {
    if (!input) return '';
    
    const sanitizationRules = {
      general: (text) => this.escapeHtml(text),
      html: (text) => this.sanitizeHTML(text),
      url: (text) => this.sanitizeURL(text),
      json: (text) => this.sanitizeJSON(text),
      css: (text) => this.sanitizeCSS(text)
    };
    
    const sanitizer = sanitizationRules[context] || sanitizationRules.general;
    return sanitizer(input);
  }

  escapeHtml(text) {
    const htmlEscapes = {
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#x27;',
      '&': '&amp;',
      '/': '&#x2F;'
    };
    
    return text.replace(/[<>"'&\/]/g, (match) => htmlEscapes[match]);
  }

  sanitizeURL(url) {
    if (!url || typeof url !== 'string') {
      return '';
    }
    
    // Allow only safe protocols
    const allowedProtocols = ['http:', 'https:', 'mailto:', 'tel:'];
    
    try {
      const urlObj = new URL(url);
      
      if (!allowedProtocols.includes(urlObj.protocol)) {
        return '';
      }
      
      // Remove javascript: and other dangerous protocols
      if (urlObj.protocol === 'javascript:' || 
          urlObj.protocol === 'vbscript:' ||
          urlObj.protocol === 'data:') {
        return '';
      }
      
      return urlObj.toString();
    } catch (error) {
      // Invalid URL, return empty string
      return '';
    }
  }

  sanitizeJSON(jsonString) {
    try {
      const parsed = JSON.parse(jsonString);
      const sanitized = this.recursiveSanitizeObject(parsed);
      return JSON.stringify(sanitized);
    } catch (error) {
      console.error('JSON sanitization error:', error);
      return '{}';
    }
  }

  recursiveSanitizeObject(obj) {
    if (typeof obj === 'string') {
      return this.escapeHtml(obj);
    }
    
    if (Array.isArray(obj)) {
      return obj.map(item => this.recursiveSanitizeObject(item));
    }
    
    if (obj && typeof obj === 'object') {
      const sanitized = {};
      for (const [key, value] of Object.entries(obj)) {
        const cleanKey = this.escapeHtml(key);
        sanitized[cleanKey] = this.recursiveSanitizeObject(value);
      }
      return sanitized;
    }
    
    return obj;
  }

  sanitizeCSS(css) {
    if (!css || typeof css !== 'string') {
      return '';
    }
    
    // Remove dangerous CSS properties and values
    const dangerousCSS = [
      'expression',
      'javascript:',
      'vbscript:',
      'data:',
      'behavior:',
      'binding:',
      '@import',
      'url(',
      '-moz-binding',
      '-webkit-binding'
    ];
    
    let sanitized = css;
    
    dangerousCSS.forEach(dangerous => {
      sanitized = sanitized.replace(new RegExp(dangerous, 'gi'), '');
    });
    
    return sanitized;
  }

  validateContentSecurityPolicy(csp) {
    const requiredDirectives = [
      'default-src',
      'script-src',
      'style-src',
      'img-src',
      'connect-src',
      'font-src',
      'object-src',
      'media-src',
      'frame-src'
    ];
    
    const cspDirectives = this.parseCSP(csp);
    const missingDirectives = requiredDirectives.filter(
      directive => !cspDirectives.hasOwnProperty(directive)
    );
    
    return {
      valid: missingDirectives.length === 0,
      missingDirectives,
      parsedCSP: cspDirectives,
      recommendations: this.getCSPRecommendations(cspDirectives)
    };
  }

  parseCSP(csp) {
    const directives = {};
    
    if (!csp) return directives;
    
    csp.split(';').forEach(directive => {
      const [key, ...values] = directive.trim().split(/\s+/);
      if (key) {
        directives[key] = values;
      }
    });
    
    return directives;
  }

  getCSPRecommendations(cspDirectives) {
    const recommendations = [];
    
    // Check for unsafe-inline
    Object.entries(cspDirectives).forEach(([directive, values]) => {
      if (values.includes("'unsafe-inline'")) {
        recommendations.push(`Consider removing 'unsafe-inline' from ${directive}`);
      }
      
      if (values.includes("'unsafe-eval'")) {
        recommendations.push(`Consider removing 'unsafe-eval' from ${directive}`);
      }
      
      if (values.includes('*')) {
        recommendations.push(`Consider being more specific than '*' in ${directive}`);
      }
    });
    
    return recommendations;
  }

  generateSecureCSP() {
    return [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https:",
      "connect-src 'self'",
      "font-src 'self'",
      "object-src 'none'",
      "media-src 'self'",
      "frame-src 'none'",
      "base-uri 'self'",
      "form-action 'self'"
    ].join('; ');
  }

  detectXSSAttempt(input) {
    if (!input || typeof input !== 'string') {
      return { detected: false, patterns: [] };
    }
    
    const detectedPatterns = [];
    
    this.xssPatterns.forEach((pattern, index) => {
      if (pattern.test(input)) {
        detectedPatterns.push({
          pattern: pattern.toString(),
          index,
          match: input.match(pattern)
        });
      }
    });
    
    return {
      detected: detectedPatterns.length > 0,
      patterns: detectedPatterns,
      severity: this.calculateXSSSeverity(detectedPatterns)
    };
  }

  calculateXSSSeverity(patterns) {
    if (patterns.length === 0) return 'none';
    if (patterns.length <= 2) return 'low';
    if (patterns.length <= 5) return 'medium';
    return 'high';
  }
}

module.exports = XSS_CrossSiteScriptingPrevention;
