// ═══════════════════════════════════════════════════════════════════════════════
// 🔧 FIXED VERSION - bananaGunClient.js
// 
// FIXES APPLIED:
// ✅ BUG #3: Improved response parsing - handle emojis, multiple formats
// ✅ Better error handling
// ✅ Message buffer to prevent missed messages
// ✅ Retry mechanism for failed sends
// ═══════════════════════════════════════════════════════════════════════════════

import { ethers } from 'ethers';
import { TelegramClient } from 'telegram';
import { StringSession } from 'telegram/sessions/index.js';
import { NewMessage } from 'telegram/events/index.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ═══════════════════════════════════════════════════════════════════════════════
// Template rendering
// ═══════════════════════════════════════════════════════════════════════════════

function renderTemplate(template, context) {
  if (!template) return '';
  return template.replace(/\{(\w+)\}/g, (_, key) => {
    const value = context[key];
    return value === undefined || value === null ? '' : String(value);
  });
}

// ═══════════════════════════════════════════════════════════════════════════════
// 🔧 FIXED: Comprehensive Banana Gun response parser
// ═══════════════════════════════════════════════════════════════════════════════

function parseBananaGunResponse(text) {
  if (!text || typeof text !== 'string') {
    return {
      status: 'unknown',
      txHash: null,
      bananaFee: null,
      gasCost: null,
      error: null,
      rawText: text
    };
  }

  // Remove ALL emojis and special Unicode chars for reliable matching
  const cleanText = text
    .replace(/[\u{1F000}-\u{1F9FF}]/gu, '') // Emojis
    .replace(/[\u{2600}-\u{26FF}]/gu, '')   // Misc symbols
    .replace(/[\u{2700}-\u{27BF}]/gu, '')   // Dingbats
    .toLowerCase();

  // ── Detect status ────────────────────────────────────────────────────────
  let status = 'unknown';
  
  if (/success|executed|bought|sold|completed|confirmed/i.test(cleanText)) {
    status = 'success';
  } else if (/pending|processing|waiting|queued/i.test(cleanText)) {
    status = 'pending';
  } else if (/fail|error|reject|cancel|denied|disabled/i.test(cleanText)) {
    status = 'failed';
  }

  // ── Extract transaction hash with multiple patterns ──────────────────────
  const txPatterns = [
    /(?:tx|hash|transaction)[:\s]*0x([a-fA-F0-9]{64})/i,
    /0x([a-fA-F0-9]{64})/  // Fallback: any 64-char hex
  ];
  
  let txHash = null;
  for (const pattern of txPatterns) {
    const match = text.match(pattern);
    if (match) {
      txHash = match[0].includes('0x') 
        ? match[0].match(/0x[a-fA-F0-9]{64}/)[0] 
        : `0x${match[1]}`;
      break;
    }
  }

  // ── Extract Banana Gun fee with multiple patterns ────────────────────────
  const feePatterns = [
    /banana\s*(?:fee|phí|cost)[:\s]*([\d.,]+)\s*(?:ETH|eth)?/i,
    /fee[:\s]*([\d.,]+)\s*(?:ETH|eth)/i,
    /phí[:\s]*([\d.,]+)\s*(?:ETH|eth)?/i
  ];
  
  let bananaFee = null;
  for (const pattern of feePatterns) {
    const match = cleanText.match(pattern);
    if (match && match[1]) {
      bananaFee = match[1].replace(',', '.');
      break;
    }
  }

  // ── Extract gas cost with multiple patterns ──────────────────────────────
  const gasPatterns = [
    /gas\s*(?:fee|cost|used|phí)[:\s]*([\d.,]+)\s*(?:ETH|eth|gwei)?/i,
    /\s*([\d.,]+)\s*(?:ETH|eth)\s*gas/i
  ];
  
  let gasCost = null;
  for (const pattern of gasPatterns) {
    const match = cleanText.match(pattern);
    if (match && match[1]) {
      let value = match[1].replace(',', '.');
      
      // If value is in Gwei, convert to ETH
      if (/gwei/i.test(pattern.source) && parseFloat(value) > 100) {
        value = (parseFloat(value) / 1e9).toString();
      }
      
      gasCost = value;
      break;
    }
  }

  // ── Extract error message if failed ───────────────────────────────────────
  let error = null;
  if (status === 'failed') {
    const errorPatterns = [
      /(?:reason|error|message)[:\s]*(.+?)(?:\n|$)/i,
      /failed[:\s]*(.+?)(?:\n|$)/i,
      /(?:disabled|rejected)[:\s]*(.+?)(?:\n|$)/i
    ];
    
    for (const pattern of errorPatterns) {
      const match = cleanText.match(pattern);
      if (match && match[1]) {
        error = match[1].trim();
        break;
      }
    }
    
    // Fallback: Use entire clean text if no specific error found
    if (!error) {
      error = cleanText.slice(0, 200); // First 200 chars
    }
  }

  return {
    status,
    txHash,
    bananaFee,
    gasCost,
    error,
    rawText: text // IMPORTANT: Always keep raw text for debugging
  };
}

// ═══════════════════════════════════════════════════════════════════════════════

function normalizeBotUsername(botUsername) {
  if (!botUsername) return '@BananaGunBot';
  if (botUsername.startsWith('@')) return botUsername;
  return `@${botUsername}`;
}

// ═══════════════════════════════════════════════════════════════════════════════
// Main Banana Gun Client with improved reliability
// ═══════════════════════════════════════════════════════════════════════════════

export class BananaGunClient {
  constructor(config) {
    this.config = config;
    this.client = null;
    this.botUsername = normalizeBotUsername(config.botUsername);
    this.pendingOrders = new Map(); // orderId => { timestamp, status, ... }
    this.messageBuffer = []; // Buffer for received messages
    this.isProcessingBuffer = false;
    this.lastMessageTime = Date.now();
  }

  async connect() {
    const { apiId, apiHash, session } = this.config;

    if (!apiId || !apiHash || !session) {
      throw new Error('Missing Telegram credentials (apiId, apiHash, session)');
    }

    const stringSession = new StringSession(session);
    
    this.client = new TelegramClient(stringSession, apiId, apiHash, {
      connectionRetries: 5,
      timeout: 10000,
      requestRetries: 3
    });

    try {
      await this.client.connect();
      console.log('[BananaGun] Connected to Telegram');
      
      // Setup message handler
      await this.setupMessageHandler();
      
      // Test connection by fetching dialogs
      try {
        await this.client.getDialogs({ limit: 1 });
        console.log('[BananaGun] Telegram session validated');
      } catch (err) {
        throw new Error('Session invalid - please regenerate StringSession');
      }
      
    } catch (err) {
      throw new Error(`Failed to connect: ${err.message}`);
    }
  }

  async setupMessageHandler() {
    // 🔧 FIXED: Improved message handling with buffer
    this.client.addEventHandler(async (event) => {
      try {
        if (!event.message) return;
        
        const sender = await event.message.getSender();
        if (!sender || sender.username !== this.botUsername.replace('@', '')) {
          return;
        }

        // Clone message immediately to avoid serialization issues
        const message = {
          id: event.message.id,
          text: event.message.message || event.message.text || '',
          date: event.message.date,
          timestamp: Date.now()
        };

        // Add to buffer
        this.messageBuffer.push(message);
        this.lastMessageTime = Date.now();
        
        console.log(`[BananaGun] Message received (buffer: ${this.messageBuffer.length})`);

        // Process buffer if not already processing
        if (!this.isProcessingBuffer) {
          this.processMessageBuffer();
        }
        
      } catch (err) {
        console.error('[BananaGun] Message handler error:', err.message);
      }
    }, new NewMessage({}));

    console.log('[BananaGun] Message handler installed');
  }

  async processMessageBuffer() {
    if (this.isProcessingBuffer) return;
    
    this.isProcessingBuffer = true;

    while (this.messageBuffer.length > 0) {
      const message = this.messageBuffer.shift();
      
      try {
        const parsed = parseBananaGunResponse(message.text);
        
        console.log('[BananaGun] Parsed message:');
        console.log(`  Status: ${parsed.status}`);
        console.log(`  TX: ${parsed.txHash ? parsed.txHash.slice(0, 10) + '...' : 'none'}`);
        console.log(`  Fee: ${parsed.bananaFee || 'unknown'}`);
        console.log(`  Gas: ${parsed.gasCost || 'unknown'}`);
        
        if (parsed.status === 'failed') {
          console.log(`  Error: ${parsed.error}`);
        }

        // Match with pending orders
        this.matchAndUpdateOrders(parsed);
        
      } catch (err) {
        console.error('[BananaGun] Buffer processing error:', err.message);
        
        // Re-queue on error
        this.messageBuffer.unshift(message);
        await sleep(1000);
      }
    }

    this.isProcessingBuffer = false;
  }

  matchAndUpdateOrders(parsed) {
    // Try to match this response with pending orders
    for (const [orderId, order] of this.pendingOrders) {
      if (order.status !== 'pending') continue;
      
      // Match based on timing (message within 60s of order)
      const timeSinceOrder = Date.now() - order.timestamp;
      if (timeSinceOrder > 60000) continue; // Too old
      
      // Update order with response
      order.status = parsed.status === 'success' ? 'confirmed' : parsed.status;
      order.response = parsed;
      order.confirmedAt = Date.now();
      
      console.log(`[BananaGun] Order ${orderId} updated: ${order.status}`);
      break; // Match first pending order
    }
  }

  async submitBuy({ token, amount, slippageBps, priorityFeeGwei, gasMultiplier, template }) {
    const orderId = `buy_${Date.now()}_${token.slice(0, 8)}`;
    
    const command = renderTemplate(template, {
      token,
      amount,
      slippageBps,
      priorityFeeGwei,
      gasMultiplier
    });

    console.log(`[BananaGun] Submitting buy order: ${command}`);

    // Send with retry
    const sent = await this.sendMessageWithRetry(command, 3);
    
    if (!sent) {
      return {
        success: false,
        error: 'Failed to send order after 3 retries',
        orderId
      };
    }

    // Track order
    this.pendingOrders.set(orderId, {
      type: 'buy',
      token,
      amount,
      timestamp: Date.now(),
      status: 'pending'
    });

    // Wait for confirmation
    const result = await this.waitForOrderConfirmation(orderId, 45000);
    
    return {
      success: result.status === 'confirmed',
      txHash: result.response?.txHash || null,
      bananaFee: result.response?.bananaFee || null,
      gasCost: result.response?.gasCost || null,
      error: result.response?.error || null,
      rawResponse: result.response?.rawText || null,
      orderId
    };
  }

  async submitSell({ token, percent, template }) {
    const orderId = `sell_${Date.now()}_${token.slice(0, 8)}`;
    
    const command = renderTemplate(template, { token, percent });

    console.log(`[BananaGun] Submitting sell order: ${command}`);

    const sent = await this.sendMessageWithRetry(command, 3);
    
    if (!sent) {
      return {
        success: false,
        error: 'Failed to send order after 3 retries',
        orderId
      };
    }

    this.pendingOrders.set(orderId, {
      type: 'sell',
      token,
      percent,
      timestamp: Date.now(),
      status: 'pending'
    });

    const result = await this.waitForOrderConfirmation(orderId, 45000);
    
    return {
      success: result.status === 'confirmed',
      txHash: result.response?.txHash || null,
      bananaFee: result.response?.bananaFee || null,
      gasCost: result.response?.gasCost || null,
      error: result.response?.error || null,
      rawResponse: result.response?.rawText || null,
      orderId
    };
  }

  async sendMessageWithRetry(text, maxRetries = 3) {
    for (let i = 0; i < maxRetries; i++) {
      try {
        await this.client.sendMessage(this.botUsername, { message: text });
        console.log(`[BananaGun] Message sent (attempt ${i + 1}/${maxRetries})`);
        return true;
      } catch (err) {
        console.error(`[BananaGun] Send failed (attempt ${i + 1}/${maxRetries}): ${err.message}`);
        
        if (i < maxRetries - 1) {
          const delay = 1000 * Math.pow(2, i); // Exponential backoff
          await sleep(delay);
        }
      }
    }
    
    return false;
  }

  async waitForOrderConfirmation(orderId, timeoutMs = 45000) {
    const startTime = Date.now();
    
    return new Promise((resolve) => {
      const checkInterval = setInterval(() => {
        const order = this.pendingOrders.get(orderId);
        
        if (!order) {
          clearInterval(checkInterval);
          resolve({ status: 'missing', response: null });
          return;
        }

        if (order.status === 'confirmed' || order.status === 'failed') {
          clearInterval(checkInterval);
          
          // Cleanup old order
          setTimeout(() => this.pendingOrders.delete(orderId), 60000);
          
          resolve({ status: order.status, response: order.response });
          return;
        }

        // Timeout
        if (Date.now() - startTime > timeoutMs) {
          clearInterval(checkInterval);
          order.status = 'timeout';
          resolve({ status: 'timeout', response: null });
        }
      }, 500); // Check every 500ms
    });
  }

  async disconnect() {
    if (this.client) {
      try {
        await this.client.disconnect();
        console.log('[BananaGun] Disconnected');
      } catch (err) {
        console.error('[BananaGun] Disconnect error:', err.message);
      }
    }
  }
}
