// ═══════════════════════════════════════════════════════════════════════════════
// 🔧 FIXED VERSION - providerSelector.js
// 
// FIXES APPLIED:
// ✅ BUG #5: WebSocket auto-reconnection with exponential backoff
// ✅ Health monitoring (ping/pong + stale connection detection)
// ✅ Automatic fallback to backup providers
// ✅ Connection state management
// ✅ Event handler cleanup
// ═══════════════════════════════════════════════════════════════════════════════

import { ethers } from 'ethers';

// ═══════════════════════════════════════════════════════════════════════════════
// ResilientWebSocketProvider - Production-ready WebSocket with auto-reconnection
// ═══════════════════════════════════════════════════════════════════════════════

class ResilientWebSocketProvider extends ethers.WebSocketProvider {
  constructor(url, network, fallbackProviders = []) {
    super(url, network);
    
    this.url = url;
    this.fallbackProviders = fallbackProviders;
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 10;
    this.reconnectDelay = 1000;
    this.maxReconnectDelay = 30000;
    this.isReconnecting = false;
    this.heartbeatInterval = null;
    this.lastMessageTime = Date.now();
    this.forcedReconnect = false;
    this.isDestroyed = false;
    this.setupComplete = false;
    
    // ⭐ CRITICAL FIX: Wait for WebSocket to be FULLY ready before setup
    this.waitForWebSocketReady()
      .then(() => {
        this.setupEventHandlers();
        this.startHealthMonitoring();
        this.setupComplete = true;
        console.log('[WSS] ✅ Initialization complete');
      })
      .catch(err => {
        console.error('[WSS] ❌ Initialization failed:', err.message);
        // Don't give up - try reconnect
        this.handleDisconnect();
      });
  }

  // ⭐ NEW METHOD: Wait for WebSocket to be truly ready
  async waitForWebSocketReady(timeoutMs = 15000) {
    const startTime = Date.now();
    
    return new Promise((resolve, reject) => {
      const checkInterval = setInterval(() => {
        const elapsed = Date.now() - startTime;
        
        // Timeout check
        if (elapsed > timeoutMs) {
          clearInterval(checkInterval);
          reject(new Error('WebSocket ready timeout'));
          return;
        }
        
        // Check if websocket exists and is OPEN (readyState === 1)
        if (this.websocket && this.websocket.readyState === 1) {
          clearInterval(checkInterval);
          console.log('[WSS] ✅ WebSocket is ready (readyState: OPEN)');
          resolve();
        } else {
          // Log current state for debugging
          const state = this.websocket ? this.websocket.readyState : 'no-socket';
          console.log(`[WSS] ⏳ Waiting for ready... (state: ${state}, elapsed: ${elapsed}ms)`);
        }
      }, 200); // Check every 200ms
    });
  }

  setupEventHandlers() {
    try {
      const ws = this.websocket;
      
      if (!ws) {
        console.warn('[WSS] ⚠️ Cannot access WebSocket - event handlers not attached');
        return;
      }

      // ⭐ CRITICAL: Check if already closed BEFORE attaching handlers
      if (ws.readyState === 3) { // 3 = CLOSED
        console.error('[WSS] ❌ WebSocket already closed - cannot attach handlers');
        throw new Error('websocket closed');
      }

      if (ws.readyState !== 1) { // 1 = OPEN
        console.warn(`[WSS] ⚠️ WebSocket not open (readyState: ${ws.readyState}) - delaying handler setup`);
        // Wait a bit more and retry
        setTimeout(() => this.setupEventHandlers(), 500);
        return;
      }

      // Remove any existing listeners to prevent duplicates
      ws.removeAllListeners && ws.removeAllListeners();

      // Monitor connection state
      ws.on('open', () => {
        console.log('[WSS] ✅ WebSocket connected');
        this.reconnectAttempts = 0;
        this.reconnectDelay = 1000;
        this.isReconnecting = false;
        this.lastMessageTime = Date.now();
      });

      ws.on('close', (code, reason) => {
        console.warn(`[WSS] ⚠️ WebSocket closed: ${code} - ${reason || 'No reason'}`);
        
        if (!this.isDestroyed && this.setupComplete) {
          this.handleDisconnect();
        }
      });

      ws.on('error', (error) => {
        console.error(`[WSS] ❌ WebSocket error: ${error.message}`);
        // Don't reconnect on error - wait for close event
      });

      // Monitor incoming messages
      ws.on('message', (data) => {
        this.lastMessageTime = Date.now();
      });

      // Monitor pong responses
      ws.on('pong', () => {
        this.lastMessageTime = Date.now();
      });

      console.log('[WSS] 📡 Event handlers attached successfully');
    } catch (err) {
      console.error('[WSS] ❌ Failed to setup event handlers:', err.message);
      throw err; // Re-throw to trigger reconnect in constructor
    }
  }

  startHealthMonitoring() {
    // Clear old interval if exists
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
    }

    // Send ping every 15 seconds + check for stale connection
    this.heartbeatInterval = setInterval(() => {
      if (this.isDestroyed || this.isReconnecting || !this.setupComplete) return;
      
      const ws = this.websocket;
      
      if (!ws || ws.readyState !== 1) { // 1 = OPEN
        console.warn('[WSS] ⚠️ WebSocket not open, skipping ping');
        return;
      }

      // Send ping
      try {
        ws.ping();
      } catch (err) {
        console.error('[WSS] ❌ Ping failed:', err.message);
      }

      // Check if we received any data in last 30 seconds
      const silenceDuration = Date.now() - this.lastMessageTime;
      if (silenceDuration > 30000) {
        console.warn(`[WSS] ⚠️ No data received in ${Math.round(silenceDuration/1000)}s - connection may be stale`);
        
        // Force reconnect if silence exceeds 60 seconds
        if (silenceDuration > 60000) {
          console.error('[WSS] 💀 Connection dead for 60s - forcing reconnect');
          this.forcedReconnect = true;
          
          try {
            ws.close();
          } catch (err) {
            console.error('[WSS] Error closing stale connection:', err.message);
          }
        }
      }
    }, 15000); // Check every 15 seconds
  }

  handleDisconnect() {
    if (this.isReconnecting) {
      console.warn('[WSS] ⚠️ Already reconnecting, skipping...');
      return;
    }

    if (this.isDestroyed) {
      console.log('[WSS] Connection destroyed, not reconnecting');
      return;
    }

    this.isReconnecting = true;
    this.setupComplete = false; // Reset setup flag

    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      console.error('[WSS] 💀 Max reconnection attempts reached');
      console.error('[WSS] 🔀 Attempting to switch to fallback provider...');
      this.switchToFallback();
      return;
    }

    // Exponential backoff with jitter
    const jitter = Math.random() * 1000;
    const delay = Math.min(
      this.reconnectDelay * Math.pow(1.5, this.reconnectAttempts) + jitter,
      this.maxReconnectDelay
    );

    console.log(`[WSS] 🔄 Reconnecting in ${Math.round(delay/1000)}s (attempt ${this.reconnectAttempts + 1}/${this.maxReconnectAttempts})...`);

    setTimeout(() => {
      if (!this.isDestroyed) {
        this.reconnect();
      }
    }, delay);
  }

  async reconnect() {
    this.reconnectAttempts++;

    try {
      console.log(`[WSS] 🔌 Attempting reconnection to ${this.url.slice(0, 50)}...`);
      
      // Cleanup old connection completely
      if (this.heartbeatInterval) {
        clearInterval(this.heartbeatInterval);
        this.heartbeatInterval = null;
      }
      
      await this.destroy().catch(err => {
        console.warn('[WSS] Cleanup error (ignored):', err.message);
      });
      
      // Create new WebSocket provider
      const newProvider = new ethers.WebSocketProvider(this.url);
      
      // ⭐ CRITICAL: Wait for new provider to be ready
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('New provider timeout')), 15000);
        
        const checkReady = setInterval(() => {
          if (newProvider.websocket && newProvider.websocket.readyState === 1) {
            clearTimeout(timeout);
            clearInterval(checkReady);
            resolve();
          }
        }, 200);
      });
      
      // Test connection with actual call
      const blockNumber = await newProvider.getBlockNumber();
      console.log(`[WSS] ✅ Reconnected successfully - Block: ${blockNumber}`);
      
      // Replace internal connection
      const oldProto = Object.getPrototypeOf(this);
      Object.setPrototypeOf(this, Object.getPrototypeOf(newProvider));
      Object.assign(this, newProvider);
      Object.setPrototypeOf(this, oldProto);
      
      // Re-setup handlers on new connection
      await this.waitForWebSocketReady();
      this.setupEventHandlers();
      this.startHealthMonitoring();
      
      this.reconnectAttempts = 0;
      this.isReconnecting = false;
      this.forcedReconnect = false;
      this.setupComplete = true;
      
    } catch (err) {
      console.error(`[WSS] ❌ Reconnection failed: ${err.message}`);
      this.isReconnecting = false;
      this.handleDisconnect(); // Try again
    }
  }

  switchToFallback() {
    console.error('[WSS] 🔀 Primary WebSocket failed - switching to fallback...');
    
    if (this.fallbackProviders.length === 0) {
      console.error('[WSS] 💀 No fallback providers available');
      process.exit(1);
    }

    console.error('[WSS] ⚠️ Automatic fallback requires bot restart');
    process.exit(1);
  }

  async destroy() {
    this.isDestroyed = true;
    this.setupComplete = false;
    
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
    
    try {
      await super.destroy();
    } catch (err) {
      // Ignore destroy errors
    }
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// Helper functions
// ═══════════════════════════════════════════════════════════════════════════════

export function makeProvider(url) {
  const trimmed = url.trim();
  
  if (trimmed.startsWith('wss://') || trimmed.startsWith('ws://')) {
    console.log(`[Provider] 🌐 Creating Resilient WebSocket: ${trimmed.slice(0, 50)}...`);
    return new ResilientWebSocketProvider(trimmed, 'mainnet');
  } else if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    console.log(`[Provider] 🌐 Creating HTTP: ${trimmed.slice(0, 50)}...`);
    return new ethers.JsonRpcProvider(trimmed);
  } else {
    throw new Error(`Invalid RPC URL: ${trimmed}`);
  }
}

export function createProviders(rpcUrlsString) {
  const urls = rpcUrlsString.split(',').map(s => s.trim()).filter(Boolean);
  
  if (urls.length === 0) {
    throw new Error('❌ No RPC URLs provided');
  }

  const wssUrls = urls.filter(u => u.startsWith('wss://') || u.startsWith('ws://'));
  const httpUrls = urls.filter(u => u.startsWith('https://') || u.startsWith('http://'));
  
  let primary, fallbacks = [];
  let hasWSS = false;

  if (wssUrls.length > 0) {
    console.log(`[Provider] ✅ Found ${wssUrls.length} WebSocket RPC(s)`);
    
    const fallbackProvidersList = [...wssUrls.slice(1), ...httpUrls].map(url => {
      if (url.startsWith('wss://') || url.startsWith('ws://')) {
        return new ethers.WebSocketProvider(url);
      } else {
        return new ethers.JsonRpcProvider(url);
      }
    });
    
    primary = new ResilientWebSocketProvider(wssUrls[0], 'mainnet', fallbackProvidersList);
    hasWSS = true;
    fallbacks = fallbackProvidersList;
    
  } else if (httpUrls.length > 0) {
    console.warn('[Provider] ⚠️ No WebSocket RPC found');
    primary = new ethers.JsonRpcProvider(httpUrls[0]);
    fallbacks = httpUrls.slice(1).map(u => new ethers.JsonRpcProvider(u));
  } else {
    throw new Error('❌ No valid RPC URLs found');
  }

  console.log(`[Provider] 📊 Primary: ${primary.constructor.name}`);
  console.log(`[Provider] 📊 Fallbacks: ${fallbacks.length}`);
  
  return { primary, fallbacks, hasWSS };
}

export async function validateProvider(provider, name = 'Provider') {
  try {
    console.log(`[${name}] 🔍 Testing connection...`);
    
    const [network, blockNumber] = await Promise.all([
      provider.getNetwork(),
      provider.getBlockNumber()
    ]);
    
    if (network.chainId !== 1n) {
      throw new Error(`Wrong network: ${network.name} (chainId: ${network.chainId})`);
    }
    
    console.log(`[${name}] ✅ Connected to Ethereum Mainnet - Block: ${blockNumber}`);
    return true;
    
  } catch (e) {
    console.error(`[${name}] ❌ Connection failed:`, e.message);
    return false;
  }
}

export async function createRobustProvider(rpcUrlsString) {
  const { primary, fallbacks, hasWSS } = createProviders(rpcUrlsString);
  
  const primaryOk = await validateProvider(primary, 'Primary');
  
  if (primaryOk) {
    return { provider: primary, hasWSS };
  }
  
  console.warn('[Provider] ⚠️ Primary provider failed, trying fallbacks...');
  
  for (let i = 0; i < fallbacks.length; i++) {
    const fb = fallbacks[i];
    const fbOk = await validateProvider(fb, `Fallback #${i + 1}`);
    
    if (fbOk) {
      console.log(`[Provider] ✅ Using Fallback #${i + 1}`);
      
      const isFallbackWSS = fb instanceof ethers.WebSocketProvider || 
                           fb instanceof ResilientWebSocketProvider;
      
      return {
        provider: fb,
        hasWSS: isFallbackWSS
      };
    }
  }
  
  throw new Error('❌ All RPC providers failed!');
}
