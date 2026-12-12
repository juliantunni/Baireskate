/**
 * Tapped another player (in the park or in the list of who's online): what you
 * can do with them. Desafiar, Ver tabla, Mensaje, Bloquear (components/sesh/player-menu.tsx).
 */
export interface MenuTarget {
  /** Their id in the live room. */
  id: string;
  name: string;
  tag: string;
}

class PlayerMenu {
  private target: MenuTarget | null = null;
  /** Looking at their board up close. */
  private board: MenuTarget | null = null;
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  get = (): MenuTarget | null => this.target;
  getBoard = (): MenuTarget | null => this.board;
  private changed(): void {
    this.listeners.forEach((l) => l());
  }

  open(target: MenuTarget): void {
    this.target = target;
    this.changed();
  }
  close(): void {
    if (!this.target) return;
    this.target = null;
    this.changed();
  }
  showBoard(target: MenuTarget | null): void {
    this.board = target;
    if (target) this.target = null;
    this.changed();
  }
}

export const playerMenu = new PlayerMenu();
