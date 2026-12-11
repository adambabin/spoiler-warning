import { useQuery } from '@tanstack/react-query';

/**
 * Turns what someone typed into the +15551234567 form the sign-in service needs.
 * Numbers without a country code are treated as US/Canada; anything else must start with +.
 * Returns null when it can't be a real number.
 */
export function normalizePhone(input: string): string | null {
  const trimmed = input.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (trimmed.startsWith('+')) {
    return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
  }
  const national = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  // US/Canada area codes and exchanges never start with 0 or 1.
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(national) ? `+1${national}` : null;
}

/** +15551234567 → (555) 123-4567; other countries are shown as stored. */
export function formatPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  const m = /^1(\d{3})(\d{3})(\d{4})$/.exec(digits);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : `+${digits}`;
}

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/**
 * Whether the project can send text-message codes. Asked of the sign-in service itself, so
 * the phone option appears as soon as an SMS provider is connected, with no redeploy, and
 * stays hidden (rather than failing) until then.
 */
export function usePhoneEnabled(): boolean {
  const { data } = useQuery({
    queryKey: ['auth-settings'],
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const res = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: anonKey ?? '' } });
      if (!res.ok) throw new Error(`settings ${res.status}`);
      const body = (await res.json()) as { external?: { phone?: boolean } };
      return Boolean(body.external?.phone);
    },
  });
  return data === true;
}
