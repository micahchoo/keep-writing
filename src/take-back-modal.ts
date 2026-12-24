// What taking a graduation back would do, shown before it is done. Only when
// more than the graduation is touched: words written since, links that will not
// follow, a piece that stays, a place that is gone.

import { Modal, Notice, Setting } from 'obsidian';
import type { App } from 'obsidian';
import type { TakeBackPlan } from './take-back';

/** Shows the lines and waits. Closed in any other way than by its button, the answer is no. */
export function agreeToTakeBack(app: App, { called, more }: TakeBackPlan): Promise<boolean> {
  return new Promise((resolve) => {
    let agreed = false;
    const modal = new Modal(app);
    modal.setTitle(`Take back “${called}”?`);
    const list = modal.contentEl.createEl('ul', { cls: 'kw-changes' });
    for (const line of more) list.createEl('li', { text: line });
    new Setting(modal.contentEl)
      .addButton((b) => b.setButtonText('Take it back').setCta().onClick(() => {
        agreed = true;
        modal.close();
      }))
      .addButton((b) => b.setButtonText('Leave it').onClick(() => modal.close()));
    modal.onClose = () => {
      modal.contentEl.empty();
      resolve(agreed);
    };
    modal.open();
  });
}

/** Long enough to read the new piece's first lines and see that it is the wrong one. */
const OFFER_MS = 15_000;

/** Say what graduated, with the way back beside it when there is one. */
export function sayGraduated(message: string, takeBack: (() => void) | null): void {
  if (!takeBack) {
    new Notice(message, OFFER_MS);
    return;
  }
  const text = createFragment((f) => {
    f.createDiv({ text: message });
    f.createDiv({ cls: 'kw-place-actions' }, (row) => {
      row.createEl('button', { text: 'Take it back' }).addEventListener('click', () => {
        notice.hide();
        takeBack();
      }, { once: true });
    });
  });
  const notice = new Notice(text, OFFER_MS);
}
