import { PartyMenuSet } from '@/lib/data';
import { fetchPartyMenuSetsAction } from '@/app/actions';

const PARTY_MENU_CLIENT_TTL_MS = 5 * 60 * 1000; // 5 phút

let cachedSets: PartyMenuSet[] | null = null;
let cachedAt = 0;
let inflightPromise: Promise<PartyMenuSet[]> | null = null;

export async function getCachedPartyMenuSetsClient(): Promise<PartyMenuSet[]> {
  const now = Date.now();
  if (cachedSets && cachedSets.length > 0 && now - cachedAt < PARTY_MENU_CLIENT_TTL_MS) {
    return cachedSets;
  }
  if (!inflightPromise) {
    inflightPromise = fetchPartyMenuSetsAction()
      .then((res) => {
        if (res && res.length > 0) {
          cachedSets = res;
          cachedAt = Date.now();
        }
        return res;
      })
      .finally(() => {
        inflightPromise = null;
      });
  }
  return inflightPromise;
}

export function setCachedPartyMenuSetsClient(sets: PartyMenuSet[]) {
  cachedSets = sets;
  cachedAt = Date.now();
}

export function invalidatePartyMenuSetsClientCache() {
  cachedSets = null;
  cachedAt = 0;
}
