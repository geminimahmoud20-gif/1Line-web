import { useSyncExternalStore } from 'react';
import { isPhoneMasked, phoneRevealVersion, subscribePhoneReveal } from '../utils/phoneReveal';

/** Is this client's number hidden right now? Re-renders when the policy changes or a reveal runs out */
export function usePhoneMasked(leadId) {
  useSyncExternalStore(subscribePhoneReveal, phoneRevealVersion, phoneRevealVersion);
  return isPhoneMasked(leadId);
}
