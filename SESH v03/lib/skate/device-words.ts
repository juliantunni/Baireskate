/**
 * Controls in words, for each device: a text that explains one is written with these, and shown through
 * `forDevice` (input-device.ts), which leaves only the one in use. `%menu%` is the joystick's button for
 * that action, as it's set.
 */
import { L } from "../i18n";

export const by = (touch: string, keys: string, pad: string): string => `{${touch}|${keys}|${pad}}`;

/** "Llevá el dedo" para arriba, a la izquierda… */
export const FLICK = L(by("Llevá el dedo", "Arrastrá con el click izquierdo", "Llevá el stick derecho"), by("Flick your finger", "Drag with the left mouse button", "Push the right stick"));
export const flick = L(by("llevá el dedo", "arrastrá con el click izquierdo", "llevá el stick derecho"), by("flick your finger", "drag with the left mouse button", "push the right stick"));
/** "Dedo" para abajo y… */
export const SLIDE = L(by("Dedo", "Arrastrá con el click izquierdo", "Stick derecho"), by("Finger", "Drag with the left mouse button", "Right stick"));
/** …after catching the edge. */
export const THEN = L(by("Dedo", "Arrastrá", "Stick"), by("Finger", "Drag", "Stick"));
/** Once it's down already: "dedo" para arriba. */
export const slide = L(by("dedo", "arrastrá", "stick"), by("finger", "drag", "stick"));
/** What does the tricks, as a thing. */
export const finger = L(by("el dedo", "el mouse", "el stick derecho"), by("your finger", "the mouse", "the right stick"));
/** Catching a rail or a coping. */
export const hook = L(by("tocá la zona derecha", "hacé click izquierdo", "apretá el stick derecho (R3)"), by("tap the right side", "left-click", "press the right stick (R3)"));
/** Holding forward (a no comply, a boneless). */
export const FORWARD = L(by("Stick izquierdo para arriba", "Mantené W", "Stick izquierdo para arriba"), by("Left stick up", "Hold W", "Left stick up"));
/** Turning, or keeping your balance. */
export const turning = L(by("con el stick izquierdo", "con A y D", "con el stick izquierdo"), by("with the left stick", "with A and D", "with the left stick"));
export const openMenu = L(by("hacé doble tap en tu personaje", "hacé doble click en tu personaje (o apretá M)", "apretá %menu%"), by("double-tap your character", "double-click your character (or press M)", "press %menu%"));
export const OPEN_MENU = L(by("Hacé doble tap en tu personaje", "Hacé doble click en tu personaje (o apretá M)", "Apretá %menu%"), by("Double-tap your character", "Double-click your character (or press M)", "Press %menu%"));
/** Picking something on screen: "tocá" la percha. */
export const press = L(by("tocá", "hacé click en", "elegí"), by("tap", "click", "pick"));
export const PRESS = L(by("Tocá", "Hacé click en", "Elegí"), by("Tap", "Click", "Pick"));
/** The camera back behind you. */
export const recenter = L(by("hacé doble tap al lado de tu personaje", "apretá R (o hacé doble click al lado de tu personaje)", "apretá %recenter%"), by("double-tap next to your character", "press R (or double-click next to your character)", "press %recenter%"));
/** Someone else in the park, to challenge them or see how they're doing ("si …"). */
export const other = L(by("presionás sobre otro jugador", "hacés click en otro jugador", "elegís a otro jugador en la lista de arriba a la izquierda"), by("you press on another player", "you click another player", "you pick another player in the list at the top left"));
/** Holding on, without moving. */
export const still = L(by("dejá el dedo apoyado quieto", "dejalo apretado sin mover el mouse", "dejalo apretado sin moverlo"), by("keep your finger down and still", "hold it without moving the mouse", "hold it without moving it"));
/** The same, as something to do. */
export const pickSomeone = L(by("tocá a alguien en el park", "hacé click en alguien del park", "elegí a alguien en la lista de arriba a la izquierda"), by("tap someone in the park", "click someone in the park", "pick someone in the list at the top left"));
