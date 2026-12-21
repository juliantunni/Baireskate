/**
 * The legal pages' facts in one place (app/legal/page.tsx). Change these and
 * bump UPDATED when the texts change.
 */

/** Who's responsible for the game and its data (Ley 25.326: el responsable de la base). */
export const OWNER = "Julián Tunni";
export const OWNER_PLACE = "Ciudad Autónoma de Buenos Aires, Argentina";

/** Where players write for anything legal: reports, deleting their data, questions. Empty: still to be set. */
export const CONTACT_EMAIL = "hola@seshplay.com";

/** Minimum age to play with an account and use chat and voice. */
export const MIN_AGE = 13;

/** Last change to the texts (shown at the top of the page). */
export const UPDATED = "21 de diciembre de 2026";

/** What the game sends to /api/account to delete everything, so a stray request can't. */
export const DELETE_CONFIRM = "BORRAR";
