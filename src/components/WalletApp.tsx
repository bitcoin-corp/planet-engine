'use client';

import { useState } from 'react';
import { signIn, walletAvailable } from '@/engine/wallet/brc100';

/** The phone's wallet app: sign in with any BRC-100 wallet (client side only: the identity key is shown, not sent). */
export function WalletApp({ originator }: { originator?: string }) {
  const [key, setKey] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'asking' | 'none' | 'refused'>('idle');
  const go = async () => {
    setState('asking');
    if (!(await walletAvailable(originator))) return setState('none');
    try {
      const id = await signIn(originator);
      setKey(id.identityKey);
      setState('idle');
    } catch {
      setState('refused');
    }
  };
  if (key)
    return (
      <div className="app-pad">
        <p>Signed in. Your identity key:</p>
        <code className="app-key">{key}</code>
        <button type="button" className="app-button" onClick={() => setKey(null)}>
          Sign out
        </button>
      </div>
    );
  return (
    <div className="app-pad">
      <p>Sign in with a BRC-100 wallet. The game only asks for your identity key; it never sees a private key and never spends.</p>
      <button type="button" className="app-button" onClick={go} disabled={state === 'asking'}>
        {state === 'asking' ? 'Asking your wallet…' : 'Sign in with wallet'}
      </button>
      {state === 'none' && <p className="app-note">No BRC-100 wallet answered. Open your wallet and try again.</p>}
      {state === 'refused' && <p className="app-note">The wallet said no.</p>}
    </div>
  );
}
