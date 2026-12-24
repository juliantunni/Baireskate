/**
 * Inviting someone (/i/<code>, which goes to ?invita=<code>): when whoever opens the link is new, signs
 * in with Google and lands a few different tricks, both get coins. The code is the player's public tag:
 * it says nothing about their account. The server decides (park-rules.ts: payInvite); this is what both
 * sides share. To someone who isn't playing yet it's always "monedas": a "$20" in a link reads as real money.
 */
export const INVITE_COINS = 20;
/** Different tricks the new one lands before it pays (a minute or two of skating). */
export const INVITE_TRICKS = 5;
/** How many invitations pay whoever sent them (the ones who come still get theirs). */
export const INVITE_MAX = 10;
export const INVITE_PARAM = "invita";
/** Set just before going to Google, for the server to know who invited you. */
export const INVITE_COOKIE = "sesh_invite";
export const INVITE_CODE = /^[0-9a-f]{16}$/;
export const invitePath = (code: string): string => `/i/${code}`;
