/** Whether the quick-open palette (Ctrl+K) is showing. */
class Palette {
  open = $state(false);

  toggle() {
    this.open = !this.open;
  }
}

export const palette = new Palette();
