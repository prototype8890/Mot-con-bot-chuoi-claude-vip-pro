import test from 'node:test';
import assert from 'node:assert/strict';

import { simulateBuySell } from '../src/simulate.js';
import { IUniswapV2Router } from '../src/exchange/uniswapV2.js';

const ROUTER = '0x00000000000000000000000000000000000000aa';
const WETH = '0x00000000000000000000000000000000000000bb';
const TOKEN = '0x00000000000000000000000000000000000000cc';

function parseCall(data, value = 0n) {
  return IUniswapV2Router.parseTransaction({ data, value });
}

test('simulateBuySell uses provided wallet address for swap sender', async () => {
  const wallet = '0x00000000000000000000000000000000000000dd';
  const amountInWei = 1_000_000_000_000_000n;
  let observedBuyOut = 0n;

  const provider = {
    async call(req) {
      const value = req.value ?? 0n;
      const parsed = parseCall(req.data, value);

      if (parsed.name === 'getAmountsOut') {
        const amountIn = parsed.args[0];
        const path = parsed.args[1].map(String);
        if (path[0].toLowerCase() === WETH.toLowerCase()) {
          observedBuyOut = amountIn * 2n;
          return IUniswapV2Router.encodeFunctionResult('getAmountsOut', [[amountIn, observedBuyOut]]);
        }
        return IUniswapV2Router.encodeFunctionResult('getAmountsOut', [[amountIn, amountIn - 1n]]);
      }

      if (parsed.name === 'swapExactETHForTokens') {
        assert.equal(req.from, wallet, 'swap simulation must use wallet as the sender');
        assert.equal(value, amountInWei, 'simulation should forward the input ETH value');
        return '0x';
      }

      throw new Error(`unexpected call ${parsed.name}`);
    }
  };

  const result = await simulateBuySell({
    provider,
    router: ROUTER,
    weth: WETH,
    token: TOKEN,
    amountInWei,
    wallet
  });

  assert.equal(result.amountOutBuy, observedBuyOut);
  assert.equal(result.amountOutSell, observedBuyOut - 1n);
});
