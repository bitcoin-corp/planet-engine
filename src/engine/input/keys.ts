/**
 * THE KEYBOARD. Which keys are held, and which went down since the last frame (`pressed`, true for one frame). Keys are
 * KeyboardEvent.code values ('KeyW', 'ShiftLeft', 'Space'), so the layout doesn't matter. Typing in an input or a text
 * box never reaches the game.
 */
export class Keys {
  private readonly held = new Set<string>();
  private readonly fresh = new Set<string>();
  private readonly offs: (() => void)[] = [];
  /** False: the game ignores the keys (the phone's open, a menu's up). */
  enabled = true;

  constructor(target: Window = window) {
    const typing = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    };
    const down = (e: KeyboardEvent) => {
      if (typing(e)) return;
      if (!this.held.has(e.code)) this.fresh.add(e.code);
      this.held.add(e.code);
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    };
    const up = (e: KeyboardEvent) => this.held.delete(e.code);
    const blur = () => this.held.clear();
    target.addEventListener('keydown', down);
    target.addEventListener('keyup', up);
    target.addEventListener('blur', blur);
    this.offs.push(
      () => target.removeEventListener('keydown', down),
      () => target.removeEventListener('keyup', up),
      () => target.removeEventListener('blur', blur),
    );
  }

  down(...codes: string[]) {
    return this.enabled && codes.some((c) => this.held.has(c));
  }

  pressed(...codes: string[]) {
    return this.enabled && codes.some((c) => this.fresh.has(c));
  }

  /** The move keys as a vector: x right, y forward, each -1..1. */
  move() {
    const x = (this.down('KeyD', 'ArrowRight') ? 1 : 0) - (this.down('KeyA', 'ArrowLeft') ? 1 : 0);
    const y = (this.down('KeyW', 'ArrowUp') ? 1 : 0) - (this.down('KeyS', 'ArrowDown') ? 1 : 0);
    return { x, y };
  }

  /** Call at the end of every frame. */
  endFrame() {
    this.fresh.clear();
  }

  dispose() {
    for (const f of this.offs) f();
    this.held.clear();
  }
}
