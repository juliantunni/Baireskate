/**
 * Controls in words, for each device: a text that explains one is written with these, and shown through
 * `forDevice` (input-device.ts), which leaves only the one in use. `%menu%` is the joystick's button for
 * that action, as it's set.
 */
export const by = (touch: string, keys: string, pad: string): string => `{${touch}|${keys}|${pad}}`;

/** "Llevá el dedo" para arriba, a la izquierda… */
export const FLICK = by("Llevá el dedo", "Arrastrá con el click izquierdo", "Llevá el stick derecho");
export const flick = by("llevá el dedo", "arrastrá con el click izquierdo", "llevá el stick derecho");
/** "Dedo" para abajo y… */
export const SLIDE = by("Dedo", "Arrastrá con el click izquierdo", "Stick derecho");
/** …after catching the edge. */
export const THEN = by("Dedo", "Arrastrá", "Stick");
/** Once it's down already: "dedo" para arriba. */
export const slide = by("dedo", "arrastrá", "stick");
/** What does the tricks, as a thing. */
export const finger = by("el dedo", "el mouse", "el stick derecho");
/** Catching a rail or a coping. */
export const hook = by("tocá la zona derecha", "hacé click izquierdo", "apretá el stick derecho (R3)");
/** Holding forward (a no comply, a boneless). */
export const FORWARD = by("Stick izquierdo para arriba", "Mantené W", "Stick izquierdo para arriba");
/** Turning, or keeping your balance. */
export const turning = by("con el stick izquierdo", "con A y D", "con el stick izquierdo");
export const openMenu = by("hacé doble tap en tu personaje", "hacé doble click en tu personaje (o apretá M)", "apretá %menu%");
export const OPEN_MENU = by("Hacé doble tap en tu personaje", "Hacé doble click en tu personaje (o apretá M)", "Apretá %menu%");
/** Picking something on screen: "tocá" la percha. */
export const press = by("tocá", "hacé click en", "elegí");
export const PRESS = by("Tocá", "Hacé click en", "Elegí");
/** The camera back behind you. */
export const recenter = by("hacé doble tap al lado de tu personaje", "apretá R (o hacé doble click al lado de tu personaje)", "apretá %recenter%");
/** Someone else in the park, to challenge them or see how they're doing ("si …"). */
export const other = by("presionás sobre otro jugador", "hacés click en otro jugador", "elegís a otro jugador en la lista de arriba a la izquierda");
/** Holding on, without moving. */
export const still = by("dejá el dedo apoyado quieto", "dejalo apretado sin mover el mouse", "dejalo apretado sin moverlo");
/** The same, as something to do. */
export const pickSomeone = by("tocá a alguien en el park", "hacé click en alguien del park", "elegí a alguien en la lista de arriba a la izquierda");
