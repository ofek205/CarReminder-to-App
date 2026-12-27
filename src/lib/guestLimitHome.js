import { createPageUrl } from '@/utils';

/**
 * Destination for "חזרה לבית" on the plate-check quota wall.
 * Guests already entered the app, so home is the guest dashboard.
 * Anonymous visitors on the public check page still go to Auth.
 */
export function guestLimitHomeHref(isGuest) {
  return createPageUrl(isGuest ? 'Dashboard' : 'Auth');
}
