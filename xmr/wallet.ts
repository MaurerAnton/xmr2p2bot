/**
 * Monero wallet-rpc client for xmr2p2bot.
 * Provides the same interface as ln/ but backed by monero-wallet-rpc.
 */
import axios from 'axios';
import dotenv from 'dotenv';
import crypto from 'crypto';

dotenv.config();

const WALLET_RPC_URL =
  process.env.MONERO_WALLET_RPC_URL || 'http://127.0.0.1:18083/json_rpc';
const WALLET_RPC_USER = process.env.MONERO_WALLET_RPC_USER || '';
const WALLET_RPC_PASS = process.env.MONERO_WALLET_RPC_PASS || '';
const RPC_TIMEOUT = parseInt(process.env.MONERO_RPC_TIMEOUT || '30', 10);

const PICO_PER_XMR = BigInt(1000000000000);

async function rpc(method: string, params: Record<string, any> = {}): Promise<any> {
  const payload = { jsonrpc: '2.0', id: '0', method, params };
  const auth =
    WALLET_RPC_USER && WALLET_RPC_PASS
      ? { username: WALLET_RPC_USER, password: WALLET_RPC_PASS }
      : undefined;
  const resp = await axios.post(WALLET_RPC_URL, payload, {
    auth,
    timeout: RPC_TIMEOUT * 1000,
  });
  if (resp.data.error) {
    throw new Error(`RPC error: ${resp.data.error.message || JSON.stringify(resp.data.error)}`);
  }
  return resp.data.result;
}

// ── Core operations (matching ln/ interface) ──────────────────────────────

/** Create a Monero subaddress for receiving payment (equivalent to hold invoice). */
export async function createReceipt(
  amount: number, // piconero
  memo: string = ''
): Promise<{ address: string; address_index: number; payment_id: string }> {
  const result = await rpc('create_address', {
    account_index: 0,
    label: memo || 'xmr2p2bot trade',
  });
  const address: string = result.address;
  const address_index: number = result.address_index;

  // Generate a payment_id for tracking
  const payment_id = crypto
    .createHash('sha256')
    .update(`${address}:${address_index}:${Date.now()}`)
    .digest('hex');

  return { address, address_index, payment_id };
}

/** Get wallet balance in piconero. */
export async function getBalance(): Promise<{ balance: number; unlocked_balance: number }> {
  const result = await rpc('get_balance', { account_index: 0 });
  return {
    balance: result.balance || 0,
    unlocked_balance: result.unlocked_balance || 0,
  };
}

/** Get wallet info (height, synced status). */
export async function getInfo(): Promise<{ height: number; synced: boolean; version: string }> {
  const result = await rpc('get_height');
  const version = await rpc('get_version');
  return {
    height: result.height || 0,
    synced: true,
    version: version.version || '',
  };
}

/** Transfer XMR to a buyer (settle the receipt). Returns tx hash. */
export async function payToBuyer(
  address: string,
  amount: number // piconero
): Promise<{ tx_hash: string; tx_key: string; amount: number; fee: number }> {
  const result = await rpc('transfer', {
    destinations: [{ address, amount }],
    account_index: 0,
    priority: 0,
    ring_size: 16,
  });
  return {
    tx_hash: result.tx_hash || '',
    tx_key: result.tx_key || '',
    amount: result.amount || amount,
    fee: result.fee || 0,
  };
}

/** Pay a specific Monero address (matching payRequest interface). */
export async function payRequest(
  address: string,
  amount: number
): Promise<{ tx_hash: string; fee: number }> {
  const result = await rpc('transfer', {
    destinations: [{ address, amount }],
    account_index: 0,
    priority: 0,
    ring_size: 16,
  });
  return {
    tx_hash: result.tx_hash || '',
    fee: result.fee || 0,
  };
}

/** Check if a payment has been received at a subaddress. */
export async function checkReceipt(
  address_index: number,
  expected_amount?: number
): Promise<{
  paid: boolean;
  amount: number;
  tx_hash: string;
  confirmations: number;
}> {
  try {
    const result = await rpc('get_transfers', {
      account_index: 0,
      in: true,
      pending: false,
    });
    const transfers = result.in || [];
    for (const tx of transfers) {
      if (tx.subaddr_index?.minor?.includes(address_index)) {
        const amount = tx.amount || 0;
        if (expected_amount && amount < expected_amount * 0.99) continue;
        return {
          paid: true,
          amount,
          tx_hash: tx.txid || '',
          confirmations: tx.confirmations || 0,
        };
      }
    }
    return { paid: false, amount: 0, tx_hash: '', confirmations: 0 };
  } catch {
    return { paid: false, amount: 0, tx_hash: '', confirmations: 0 };
  }
}

/** Check if an outgoing payment is still pending. */
export async function isPendingPayment(tx_hash: string): Promise<boolean> {
  try {
    const result = await rpc('get_transfer_by_txid', { txid: tx_hash });
    return !result.transfer || result.transfer.confirmations < 10;
  } catch {
    return true; // assume pending if can't check
  }
}

/** Get incoming transfers since a given subaddress index. */
export async function getIncomingTransfers(
  min_subaddr_index: number = 0
): Promise<
  Array<{ amount: number; tx_hash: string; address_index: number; confirmations: number }>
> {
  const result = await rpc('get_transfers', {
    account_index: 0,
    in: true,
    pending: false,
  });
  const transfers = result.in || [];
  return transfers
    .filter((tx: any) => {
      const minors = tx.subaddr_index?.minor || [];
      return minors.some((si: number) => si >= min_subaddr_index);
    })
    .map((tx: any) => ({
      amount: tx.amount || 0,
      tx_hash: tx.txid || '',
      address_index: Math.min(...(tx.subaddr_index?.minor || [0])),
      confirmations: tx.confirmations || 0,
    }));
}

/** Convert XMR string to piconero. */
export function xmrToPico(xmr: number): number {
  return Math.floor(xmr * 1e12);
}

/** Convert piconero to XMR string. */
export function picoToXmr(pico: number): string {
  return (pico / 1e12).toFixed(12);
}

export { rpc, WALLET_RPC_URL, PICO_PER_XMR };
