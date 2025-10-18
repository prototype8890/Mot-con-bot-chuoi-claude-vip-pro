// ═══════════════════════════════════════════════════════════════════════════════
// 🔧 FIXED VERSION - enhancedNotifier.js (v2.1 - NULL SAFE)
//
// FIXES APPLIED:
// ✅ BUG #10: Added missing notifyBananaGunBuySuccess() method
// ✅ BUG #10: Added missing notifyBananaSellComplete() method
// ✅ BUG #16: NULL SAFE - All .slice() calls now check for undefined
// ✅ Better error handling for all notification methods
// ═══════════════════════════════════════════════════════════════════════════════

import { ethers } from 'ethers';

// ⭐ HELPER: Safe string slice with fallback
function safeSlice(str, start, end, fallback = 'unknown') {
  if (!str || typeof str !== 'string') return fallback;
  if (str.length < end) return str;
  return str.slice(start, end);
}

export class EnhancedNotifier {
  constructor(telegramBot, chatId) {
    this.bot = telegramBot;
    this.chatId = chatId;
    this.enabled = Boolean(telegramBot && chatId);
  }

  async send(message) {
    if (!this.enabled) return;
    try {
      await this.bot.sendMessage(this.chatId, message, {
        disable_web_page_preview: true,
        parse_mode: 'Markdown'
      });
    } catch (error) {
      console.error('[Notifier] Send failed:', error.message);
    }
  }

  async notifyBoot({ network, chainId, hasWSS, settings }) {
    const msg = `🚀 **SCANNER ONLINE**\n\n` +
      `━━━━━━━━━━━━━━━━\n` +
      `🌐 Network: ${network} (${chainId})\n` +
      `🔌 RPC: ${hasWSS ? 'WebSocket ✅ realtime' : 'HTTP fallback ⚠️'}\n\n` +
      `⚙️ **Filters:**\n` +
      `• LP Range: ${settings.minLP}-${settings.maxLP} ETH\n` +
      `• Tax Limit: ${settings.taxMax} BPS (mode: ${settings.taxMode})\n` +
      `• Price Guard: ${settings.priceGuard ? `${settings.priceMultiple}x` : 'Disabled'}\n` +
      `• Max Positions: ${settings.maxPositions}\n\n` +
      `🍌 Banana Gun auto trade enabled\n` +
      `⏰ ${new Date().toLocaleTimeString('vi-VN')}`;
    await this.send(msg);
  }

  // ⭐ FIXED: NULL SAFE
  async notifyCandidate({ pair, token, lpEth, deployer, blockNumber, lpTxHash }) {
    try {
      // Validate required fields
      if (!token || !pair) {
        console.warn('[Notifier] Invalid candidate data - skipping notification');
        return;
      }

      const tokenShort = safeSlice(token, 0, 10);
      const deployerShort = safeSlice(deployer, 0, 10);
      const lpAmount = typeof lpEth === 'number' ? lpEth.toFixed(4) : '?';
      
      const dexscreener = `https://dexscreener.com/ethereum/${pair}`;
      const etherscan = `https://etherscan.io/address/${token}`;
      const lpTxLink = lpTxHash ? `https://etherscan.io/tx/${lpTxHash}` : null;
      
      const msg = `🔍 **CANDIDATE DETECTED**\n\n` +
        `━━━━━━━━━━━━━━━━\n` +
        `🪙 Token: \`${tokenShort}...\`\n` +
        `💧 LP: **${lpAmount} ETH**\n` +
        `📦 Block: #${blockNumber || '?'}\n` +
        `👤 Deployer: \`${deployerShort}...\`\n` +
        `🔗 [Dexscreener](${dexscreener}) | [Etherscan](${etherscan})\n` +
        (lpTxLink ? `🔗 [LP TX](${lpTxLink})\n` : '') +
        `⏰ ${new Date().toLocaleTimeString('vi-VN')}`;
      
      await this.send(msg);
    } catch (err) {
      console.error('[Notifier] notifyCandidate error:', err.message);
    }
  }

  // ⭐ FIXED: NULL SAFE
  async notifySkip({ token, pair, reason, details, blockNumber, lpEth }) {
    try {
      const tokenShort = safeSlice(token, 0, 10);
      const lpAmount = typeof lpEth === 'number' ? lpEth.toFixed(4) : 'unknown';
      
      const msg = `⏭️ **SKIPPED**\n\n` +
        `━━━━━━━━━━━━━━━━\n` +
        `🪙 Token: \`${tokenShort}...\`\n` +
        `💧 LP: ${lpAmount} ETH\n` +
        `📦 Block: #${blockNumber || 'unknown'}\n` +
        `❌ Reason: **${reason}**\n` +
        (details ? `📝 ${details}\n` : '') +
        `⏰ ${new Date().toLocaleTimeString('vi-VN')}`;
      
      await this.send(msg);
    } catch (err) {
      console.error('[Notifier] notifySkip error:', err.message);
    }
  }

  // ⭐ FIXED: NULL SAFE
  async notifySignal({ token, pair, tokenName, tokenSymbol, lpEth, basePrice, taxBps, blockNumber }) {
    try {
      const tokenShort = safeSlice(token, 0, 10);
      const tokenDisplay = tokenSymbol || tokenName || `${tokenShort}...`;
      const lpAmount = typeof lpEth === 'number' ? lpEth.toFixed(4) : '?';
      const priceDisplay = typeof basePrice === 'number' ? basePrice.toFixed(0) : '?';
      
      const dexscreener = `https://dexscreener.com/ethereum/${pair}`;
      const etherscan = `https://etherscan.io/address/${token}`;
      
      const msg = `🎯 **SIGNAL - PASSED ALL FILTERS**\n\n` +
        `━━━━━━━━━━━━━━━━\n` +
        `🪙 Token: **${tokenDisplay}**\n` +
        `📍 Address: \`${tokenShort}...\`\n` +
        `💧 LP: **${lpAmount} ETH**\n` +
        `💰 Price: ${priceDisplay} tokens/ETH\n` +
        `📊 Tax: ${taxBps || '?'} BPS\n` +
        `📦 Block: #${blockNumber || '?'}\n` +
        `🔗 [Dexscreener](${dexscreener}) | [Etherscan](${etherscan})\n` +
        `⏰ ${new Date().toLocaleTimeString('vi-VN')}\n\n` +
        `⚠️ Banana Gun not configured - manual trade required`;
      
      await this.send(msg);
    } catch (err) {
      console.error('[Notifier] notifySignal error:', err.message);
    }
  }

  // ⭐ FIXED: NULL SAFE
  async notifyBananaGunOrderError({ token, pair, error, response, action = 'buy' }) {
    try {
      const tokenShort = safeSlice(token, 0, 10);
      const responseSnippet = response && typeof response === 'string' 
        ? safeSlice(response, 0, 200) + '...' 
        : '';
      
      const msg = `❌ **BANANA GUN ${action.toUpperCase()} FAILED**\n\n` +
        `━━━━━━━━━━━━━━━━\n` +
        `🪙 Token: \`${tokenShort}...\`\n` +
        `❌ Error: ${error}\n` +
        (responseSnippet ? `📝 Response: ${responseSnippet}\n` : '') +
        `⏰ ${new Date().toLocaleTimeString('vi-VN')}`;
      
      await this.send(msg);
    } catch (err) {
      console.error('[Notifier] notifyBananaGunOrderError error:', err.message);
    }
  }

  // ⭐ FIXED: NULL SAFE
  async notifyBananaGunBuySuccess({
    token, pair, tokenName, tokenSymbol,
    lpBlock, buyBlock, txHash, bananaFee, gasCost
  }) {
    try {
      const tokenShort = safeSlice(token, 0, 10);
      const tokenDisplay = tokenSymbol || tokenName || `${tokenShort}...`;
      
      const dexscreener = `https://dexscreener.com/ethereum/${pair}`;
      const etherscan = txHash ? `https://etherscan.io/tx/${txHash}` : null;
      
      const gasDisplay = gasCost ? `${parseFloat(gasCost).toFixed(6)} ETH` : 'unknown';
      const feeDisplay = bananaFee ? `${parseFloat(bananaFee).toFixed(6)} ETH` : 'unknown';
      
      const msg = `✅ **BUY CONFIRMED**\n\n` +
        `━━━━━━━━━━━━━━━━\n` +
        `🪙 Token: **${tokenDisplay}**\n` +
        `📍 Address: \`${tokenShort}...\`\n` +
        `📦 LP Block: #${lpBlock} → Buy: #${buyBlock}\n` +
        `⛽ Gas: ${gasDisplay}\n` +
        `🍌 Fee: ${feeDisplay}\n` +
        `🔗 [Dexscreener](${dexscreener})\n` +
        (etherscan ? `🔗 [TX](${etherscan})\n` : '') +
        `⏰ ${new Date().toLocaleTimeString('vi-VN')}`;
      
      await this.send(msg);
    } catch (err) {
      console.error('[Notifier] notifyBananaGunBuySuccess error:', err.message);
    }
  }

  // ⭐ FIXED: NULL SAFE
  async notifyBananaSellComplete({
    token, pair, tokenName, tokenSymbol,
    reason, rugInfo,
    buyBlock, sellBlock,
    pnlPct, pnlEth, totalGasEth, totalBananaFees,
    buyTxHash, sellTxHash
  }) {
    try {
      const tokenShort = safeSlice(token, 0, 10);
      const tokenDisplay = tokenSymbol || tokenName || `${tokenShort}...`;
      
      const dexscreener = `https://dexscreener.com/ethereum/${pair}`;
      const buyEtherscan = buyTxHash ? `https://etherscan.io/tx/${buyTxHash}` : null;
      const sellEtherscan = sellTxHash ? `https://etherscan.io/tx/${sellTxHash}` : null;
      
      const pnlEmoji = pnlPct >= 0 ? '📈' : '📉';
      const reasonEmoji = rugInfo ? '🚨' : '⏰';
      const reasonText = rugInfo ? `${reason} (${rugInfo.kind || 'rug'})` : reason;
      
      const blockDiff = buyBlock && sellBlock ? sellBlock - buyBlock : '?';
      
      const msg = `${pnlEmoji} **SELL COMPLETED** ${reasonEmoji}\n\n` +
        `━━━━━━━━━━━━━━━━\n` +
        `🪙 Token: **${tokenDisplay}**\n` +
        `📍 Address: \`${tokenShort}...\`\n` +
        `📦 Buy: #${buyBlock} → Sell: #${sellBlock} (${blockDiff} blocks)\n` +
        `💰 P/L: **${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(2)}%** (${pnlEth >= 0 ? '+' : ''}${pnlEth.toFixed(6)} ETH)\n` +
        `⛽ Gas: ${totalGasEth.toFixed(6)} ETH\n` +
        `🍌 Fees: ${totalBananaFees.toFixed(6)} ETH\n` +
        `📝 Reason: ${reasonText}\n` +
        `🔗 [Dexscreener](${dexscreener})\n` +
        (buyEtherscan ? `🔗 [Buy TX](${buyEtherscan})\n` : '') +
        (sellEtherscan ? `🔗 [Sell TX](${sellEtherscan})\n` : '') +
        `⏰ ${new Date().toLocaleTimeString('vi-VN')}`;
      
      await this.send(msg);
    } catch (err) {
      console.error('[Notifier] notifyBananaSellComplete error:', err.message);
    }
  }
}

// Helper function to calculate gas cost from receipt
export function calculateGasCost(receipt) {
  if (!receipt || !receipt.gasUsed) return null;
  try {
    const gasUsed = BigInt(receipt.gasUsed.toString());
    const gasPrice = receipt.gasPrice ? BigInt(receipt.gasPrice.toString()) : 0n;
    const effectiveGasPrice = receipt.effectiveGasPrice ? BigInt(receipt.effectiveGasPrice.toString()) : gasPrice;
    if (effectiveGasPrice === 0n) return null;
    const costWei = gasUsed * effectiveGasPrice;
    const costEth = Number(costWei) / 1e18;
    return costEth.toFixed(6);
  } catch (err) {
    console.error('[calculateGasCost] Error:', err.message);
    return null;
  }
}
