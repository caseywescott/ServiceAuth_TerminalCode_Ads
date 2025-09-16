const grpc = require('@grpc/grpc-js');
const protoLoader = require('@grpc/proto-loader');
const EventEmitter = require('events');

class gRPC_BidirectionalStreamingProtocol extends EventEmitter {
  constructor(protoPath, serviceName, options = {}) {
    super();
    
    this.protoPath = protoPath;
    this.serviceName = serviceName;
    this.options = {
      keepCase: true,
      longs: String,
      enums: String,
      defaults: true,
      oneofs: true,
      ...options
    };
    
    this.server = null;
    this.client = null;
    this.activeStreams = new Map();
    this.streamStats = {
      totalStreams: 0,
      activeStreams: 0,
      messagesReceived: 0,
      messagesSent: 0,
      errors: 0
    };
    
    this.loadProtoDefinition();
  }

  loadProtoDefinition() {
    try {
      this.packageDefinition = protoLoader.loadSync(this.protoPath, this.options);
      this.protoDescriptor = grpc.loadPackageDefinition(this.packageDefinition);
      console.log(`Proto definition loaded for service: ${this.serviceName}`);
    } catch (error) {
      console.error('Error loading proto definition:', error);
      throw error;
    }
  }

  createServer(host = '0.0.0.0', port = 50051) {
    this.server = new grpc.Server();
    
    // Add bidirectional streaming service
    this.server.addService(this.getServiceDefinition(), {
      bidirectionalStream: this.handleBidirectionalStream.bind(this),
      clientStream: this.handleClientStream.bind(this),
      serverStream: this.handleServerStream.bind(this),
      unaryCall: this.handleUnaryCall.bind(this)
    });

    const bindAddress = `${host}:${port}`;
    this.server.bindAsync(bindAddress, grpc.ServerCredentials.createInsecure(), (err, port) => {
      if (err) {
        console.error('Server binding failed:', err);
        this.emit('error', err);
        return;
      }
      
      console.log(`gRPC server started on ${bindAddress}`);
      this.server.start();
      this.emit('serverStarted', { host, port });
    });

    return this.server;
  }

  handleBidirectionalStream(call) {
    const streamId = this.generateStreamId();
    this.activeStreams.set(streamId, call);
    this.streamStats.totalStreams++;
    this.streamStats.activeStreams++;

    console.log(`Bidirectional stream ${streamId} opened`);

    call.on('data', (data) => {
      this.streamStats.messagesReceived++;
      console.log(`Stream ${streamId} received:`, data);
      
      this.emit('messageReceived', { streamId, data });
      
      // Echo back with processing timestamp
      const response = {
        ...data,
        processed: true,
        timestamp: new Date().toISOString(),
        streamId: streamId
      };
      
      call.write(response);
      this.streamStats.messagesSent++;
    });

    call.on('end', () => {
      console.log(`Stream ${streamId} ended by client`);
      this.activeStreams.delete(streamId);
      this.streamStats.activeStreams--;
      call.end();
      this.emit('streamEnded', { streamId });
    });

    call.on('error', (error) => {
      console.error(`Stream ${streamId} error:`, error);
      this.streamStats.errors++;
      this.activeStreams.delete(streamId);
      this.streamStats.activeStreams--;
      this.emit('streamError', { streamId, error });
    });

    // Send initial greeting
    call.write({
      message: 'Bidirectional stream established',
      streamId: streamId,
      timestamp: new Date().toISOString()
    });
    this.streamStats.messagesSent++;
  }

  handleClientStream(call, callback) {
    const streamId = this.generateStreamId();
    const receivedData = [];
    
    console.log(`Client stream ${streamId} opened`);

    call.on('data', (data) => {
      this.streamStats.messagesReceived++;
      receivedData.push(data);
      console.log(`Client stream ${streamId} received:`, data);
    });

    call.on('end', () => {
      const response = {
        streamId: streamId,
        totalMessages: receivedData.length,
        summary: this.summarizeData(receivedData),
        processed: true
      };
      
      callback(null, response);
      this.streamStats.messagesSent++;
      console.log(`Client stream ${streamId} completed`);
    });

    call.on('error', (error) => {
      console.error(`Client stream ${streamId} error:`, error);
      this.streamStats.errors++;
      callback(error);
    });
  }

  handleServerStream(call) {
    const streamId = this.generateStreamId();
    const request = call.request;
    
    console.log(`Server stream ${streamId} started for:`, request);

    let messageCount = 0;
    const maxMessages = request.maxMessages || 10;
    
    const sendData = () => {
      if (messageCount >= maxMessages) {
        call.end();
        console.log(`Server stream ${streamId} completed`);
        return;
      }

      const data = {
        streamId: streamId,
        messageNumber: messageCount + 1,
        timestamp: new Date().toISOString(),
        data: `Server message ${messageCount + 1} for ${request.clientId}`
      };

      call.write(data);
      this.streamStats.messagesSent++;
      messageCount++;

      setTimeout(sendData, request.interval || 1000);
    };

    call.on('error', (error) => {
      console.error(`Server stream ${streamId} error:`, error);
      this.streamStats.errors++;
    });

    sendData();
  }

  handleUnaryCall(call, callback) {
    const request = call.request;
    console.log('Unary call received:', request);

    const response = {
      message: `Processed: ${request.message}`,
      timestamp: new Date().toISOString(),
      requestId: this.generateStreamId()
    };

    callback(null, response);
    this.streamStats.messagesReceived++;
    this.streamStats.messagesSent++;
  }

  createClient(host = 'localhost', port = 50051) {
    const address = `${host}:${port}`;
    const ServiceClient = this.getServiceClient();
    
    this.client = new ServiceClient(address, grpc.credentials.createInsecure());
    console.log(`gRPC client connected to ${address}`);
    
    return this.client;
  }

  createBidirectionalStream() {
    if (!this.client) {
      throw new Error('Client not initialized. Call createClient() first.');
    }

    const stream = this.client.bidirectionalStream();
    const streamId = this.generateStreamId();

    stream.on('data', (data) => {
      console.log(`Client received from stream ${streamId}:`, data);
      this.emit('clientMessageReceived', { streamId, data });
    });

    stream.on('end', () => {
      console.log(`Client stream ${streamId} ended`);
      this.emit('clientStreamEnded', { streamId });
    });

    stream.on('error', (error) => {
      console.error(`Client stream ${streamId} error:`, error);
      this.emit('clientStreamError', { streamId, error });
    });

    return { stream, streamId };
  }

  generateStreamId() {
    return `stream_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  summarizeData(dataArray) {
    return {
      totalItems: dataArray.length,
      firstItem: dataArray[0] || null,
      lastItem: dataArray[dataArray.length - 1] || null,
      summary: `Processed ${dataArray.length} items`
    };
  }

  getServiceDefinition() {
    // This would normally come from the proto file
    return this.protoDescriptor[this.serviceName].service;
  }

  getServiceClient() {
    return this.protoDescriptor[this.serviceName];
  }

  getStats() {
    return {
      ...this.streamStats,
      uptime: process.uptime(),
      memoryUsage: process.memoryUsage(),
      activeStreamIds: Array.from(this.activeStreams.keys())
    };
  }

  closeAllStreams() {
    for (const [streamId, stream] of this.activeStreams) {
      try {
        stream.end();
        console.log(`Stream ${streamId} closed`);
      } catch (error) {
        console.error(`Error closing stream ${streamId}:`, error);
      }
    }
    
    this.activeStreams.clear();
    this.streamStats.activeStreams = 0;
  }

  shutdown() {
    this.closeAllStreams();
    
    if (this.server) {
      this.server.tryShutdown((error) => {
        if (error) {
          console.error('Error shutting down server:', error);
          this.server.forceShutdown();
        } else {
          console.log('gRPC server shut down gracefully');
        }
      });
    }

    if (this.client) {
      this.client.close();
      console.log('gRPC client closed');
    }
  }
}

module.exports = gRPC_BidirectionalStreamingProtocol;
