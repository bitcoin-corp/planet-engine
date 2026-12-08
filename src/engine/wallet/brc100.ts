import { WalletClient } from '@bsv/sdk';

/**
 * WALLET SIGN-IN, client side only, through the open BRC-100 wallet interface (@bsv/sdk's WalletClient): any BRC-100
 * wallet the player has (a browser extension, a desktop wallet on localhost, a mobile wallet's bridge) answers it. The
 * engine asks for the wallet's identity key and, optionally, a signature over a nonce, and nothing else: it never sees a
 * private key, never spends, and never sends anything anywhere. A city that wants a server to trust the identity sends
 * the signed nonce to its own server and verifies it there (see README: "Proving a wallet to your server").
 */
export interface WalletIdentity {
  /** The wallet's identity public key (compressed, hex). */
  identityKey: string;
}

export interface SignedNonce {
  identityKey: string;
  nonce: string;
  /** DER signature, hex, made under protocol [1, '<city id> sign in'] (the id lower-cased, other characters as spaces), key id '1', counterparty 'anyone'. */
  signature: string;
}

/** BRC-43 protocol names: lower-case letters, digits and single spaces only. */
function protocolName(cityId: string) {
  return cityId.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() || 'city';
}

let client: WalletClient | null = null;
function wallet(originator?: string) {
  if (!client) client = new WalletClient('auto', originator);
  return client;
}

/** Is a BRC-100 wallet there to answer? (Quick: false when none is.) */
export async function walletAvailable(originator?: string): Promise<boolean> {
  try {
    const r = await wallet(originator).isAuthenticated();
    return !!r.authenticated;
  } catch {
    return false;
  }
}

/** Ask the wallet who it is (the wallet shows the player a prompt). */
export async function signIn(originator?: string): Promise<WalletIdentity> {
  const r = await wallet(originator).getPublicKey({ identityKey: true });
  return { identityKey: r.publicKey };
}

/** Sign a nonce (from your own server) to prove the identity to it. */
export async function signNonce(cityId: string, nonce: string, originator?: string): Promise<SignedNonce> {
  const w = wallet(originator);
  const { publicKey } = await w.getPublicKey({ identityKey: true });
  const data = Array.from(new TextEncoder().encode(nonce));
  const r = await w.createSignature({ data, protocolID: [1, `${protocolName(cityId)} sign in`], keyID: '1', counterparty: 'anyone' });
  const hex = r.signature.map((b) => b.toString(16).padStart(2, '0')).join('');
  return { identityKey: publicKey, nonce, signature: hex };
}
