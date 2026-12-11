// Finds the local Supabase stack that `npm run db:start` runs. The browser tests create users
// and games, so they must never point at the hosted project: anything but localhost is refused.

import { execSync } from 'node:child_process';

export type Stack = { url: string; anonKey: string; serviceKey: string; mailUrl: string };

export function localStack(): Stack {
  let s: Record<string, string>;
  try {
    s = JSON.parse(execSync('npx supabase status -o json', { stdio: ['ignore', 'pipe', 'ignore'] }).toString());
  } catch {
    throw new Error('The local Supabase stack is not running. Start it with: npm run db:start');
  }
  const stack = {
    url: s.API_URL,
    anonKey: s.ANON_KEY ?? s.PUBLISHABLE_KEY,
    serviceKey: s.SERVICE_ROLE_KEY ?? s.SECRET_KEY,
    mailUrl: s.MAILPIT_URL ?? s.INBUCKET_URL,
  };
  if (!stack.url || !stack.anonKey || !stack.serviceKey) throw new Error('Could not read the local stack\'s URL and keys.');
  if (!['127.0.0.1', 'localhost'].includes(new URL(stack.url).hostname)) {
    throw new Error(`Refusing to run browser tests against ${stack.url}: only a local stack is allowed.`);
  }
  return stack;
}
