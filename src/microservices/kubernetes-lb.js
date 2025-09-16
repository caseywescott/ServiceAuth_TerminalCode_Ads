const k8s = require('@kubernetes/client-node');

class KubernetesLoadBalancerConfiguration {
  constructor() {
    this.kc = new k8s.KubeConfig();
    this.kc.loadFromDefault();
    
    this.k8sApi = this.kc.makeApiClient(k8s.CoreV1Api);
    this.appsV1Api = this.kc.makeApiClient(k8s.AppsV1Api);
    this.networkingV1Api = this.kc.makeApiClient(k8s.NetworkingV1Api);
    
    this.loadBalancerConfigs = new Map();
  }

  async createLoadBalancerService(serviceName, namespace, selector, ports, options = {}) {
    const serviceSpec = {
      apiVersion: 'v1',
      kind: 'Service',
      metadata: {
        name: serviceName,
        namespace: namespace,
        labels: {
          app: serviceName,
          component: 'load-balancer'
        },
        annotations: {
          'service.beta.kubernetes.io/aws-load-balancer-type': options.type || 'nlb',
          'service.beta.kubernetes.io/aws-load-balancer-cross-zone-load-balancing-enabled': 'true',
          'service.beta.kubernetes.io/aws-load-balancer-backend-protocol': options.protocol || 'tcp'
        }
      },
      spec: {
        type: 'LoadBalancer',
        selector: selector,
        ports: ports.map(port => ({
          name: port.name || `port-${port.port}`,
          port: port.port,
          targetPort: port.targetPort || port.port,
          protocol: port.protocol || 'TCP'
        })),
        sessionAffinity: options.sessionAffinity || 'None',
        loadBalancerSourceRanges: options.sourceRanges || []
      }
    };

    try {
      const response = await this.k8sApi.createNamespacedService(namespace, serviceSpec);
      console.log(`LoadBalancer service ${serviceName} created in namespace ${namespace}`);
      
      this.loadBalancerConfigs.set(serviceName, {
        namespace,
        selector,
        ports,
        options,
        createdAt: new Date()
      });
      
      return response.body;
    } catch (error) {
      console.error(`Error creating LoadBalancer service: ${error.message}`);
      throw error;
    }
  }

  async createIngress(ingressName, namespace, rules, options = {}) {
    const ingressSpec = {
      apiVersion: 'networking.k8s.io/v1',
      kind: 'Ingress',
      metadata: {
        name: ingressName,
        namespace: namespace,
        annotations: {
          'kubernetes.io/ingress.class': options.ingressClass || 'nginx',
          'nginx.ingress.kubernetes.io/ssl-redirect': 'true',
          'nginx.ingress.kubernetes.io/use-regex': 'true',
          'nginx.ingress.kubernetes.io/upstream-hash-by': options.hashBy || '$request_uri',
          'nginx.ingress.kubernetes.io/load-balance': options.loadBalanceMethod || 'round_robin'
        }
      },
      spec: {
        tls: options.tls || [],
        rules: rules.map(rule => ({
          host: rule.host,
          http: {
            paths: rule.paths.map(path => ({
              path: path.path,
              pathType: path.pathType || 'Prefix',
              backend: {
                service: {
                  name: path.serviceName,
                  port: {
                    number: path.servicePort
                  }
                }
              }
            }))
          }
        }))
      }
    };

    try {
      const response = await this.networkingV1Api.createNamespacedIngress(namespace, ingressSpec);
      console.log(`Ingress ${ingressName} created in namespace ${namespace}`);
      return response.body;
    } catch (error) {
      console.error(`Error creating Ingress: ${error.message}`);
      throw error;
    }
  }

  async updateLoadBalancerWeights(serviceName, namespace, weights) {
    try {
      // Get current deployment
      const deploymentsResponse = await this.appsV1Api.listNamespacedDeployment(namespace);
      const deployments = deploymentsResponse.body.items.filter(
        deployment => deployment.metadata.labels?.app === serviceName
      );

      for (const deployment of deployments) {
        const deploymentName = deployment.metadata.name;
        const currentReplicas = deployment.spec.replicas;
        const targetReplicas = Math.ceil(currentReplicas * (weights[deploymentName] || 1));

        if (targetReplicas !== currentReplicas) {
          await this.scaleDeployment(deploymentName, namespace, targetReplicas);
        }
      }

      console.log(`Load balancer weights updated for service ${serviceName}`);
    } catch (error) {
      console.error(`Error updating load balancer weights: ${error.message}`);
      throw error;
    }
  }

  async scaleDeployment(deploymentName, namespace, replicas) {
    const scaleSpec = {
      spec: {
        replicas: replicas
      }
    };

    try {
      await this.appsV1Api.patchNamespacedDeploymentScale(
        deploymentName, 
        namespace, 
        scaleSpec,
        undefined,
        undefined,
        undefined,
        undefined,
        { headers: { 'Content-Type': 'application/merge-patch+json' } }
      );
      
      console.log(`Deployment ${deploymentName} scaled to ${replicas} replicas`);
    } catch (error) {
      console.error(`Error scaling deployment: ${error.message}`);
      throw error;
    }
  }

  async getLoadBalancerStatus(serviceName, namespace) {
    try {
      const response = await this.k8sApi.readNamespacedService(serviceName, namespace);
      const service = response.body;
      
      return {
        name: serviceName,
        namespace: namespace,
        type: service.spec.type,
        clusterIP: service.spec.clusterIP,
        externalIPs: service.spec.externalIPs || [],
        loadBalancer: service.status.loadBalancer || {},
        ports: service.spec.ports,
        selector: service.spec.selector,
        endpoints: await this.getServiceEndpoints(serviceName, namespace)
      };
    } catch (error) {
      console.error(`Error getting load balancer status: ${error.message}`);
      throw error;
    }
  }

  async getServiceEndpoints(serviceName, namespace) {
    try {
      const response = await this.k8sApi.readNamespacedEndpoints(serviceName, namespace);
      const endpoints = response.body;
      
      const endpointList = [];
      if (endpoints.subsets) {
        endpoints.subsets.forEach(subset => {
          subset.addresses?.forEach(address => {
            subset.ports?.forEach(port => {
              endpointList.push({
                ip: address.ip,
                port: port.port,
                protocol: port.protocol,
                ready: true
              });
            });
          });
          
          subset.notReadyAddresses?.forEach(address => {
            subset.ports?.forEach(port => {
              endpointList.push({
                ip: address.ip,
                port: port.port,
                protocol: port.protocol,
                ready: false
              });
            });
          });
        });
      }
      
      return endpointList;
    } catch (error) {
      console.error(`Error getting service endpoints: ${error.message}`);
      return [];
    }
  }

  async healthCheck() {
    const healthStatus = {
      kubernetes: false,
      loadBalancers: [],
      totalServices: 0,
      healthyServices: 0
    };

    try {
      // Check Kubernetes API connectivity
      await this.k8sApi.listNamespace();
      healthStatus.kubernetes = true;

      // Check all configured load balancers
      for (const [serviceName, config] of this.loadBalancerConfigs) {
        try {
          const status = await this.getLoadBalancerStatus(serviceName, config.namespace);
          const isHealthy = status.loadBalancer.ingress && status.loadBalancer.ingress.length > 0;
          
          healthStatus.loadBalancers.push({
            name: serviceName,
            namespace: config.namespace,
            healthy: isHealthy,
            status: status
          });
          
          healthStatus.totalServices++;
          if (isHealthy) {
            healthStatus.healthyServices++;
          }
        } catch (error) {
          healthStatus.loadBalancers.push({
            name: serviceName,
            namespace: config.namespace,
            healthy: false,
            error: error.message
          });
          healthStatus.totalServices++;
        }
      }
    } catch (error) {
      console.error(`Kubernetes health check failed: ${error.message}`);
    }

    return healthStatus;
  }
}

module.exports = KubernetesLoadBalancerConfiguration;
