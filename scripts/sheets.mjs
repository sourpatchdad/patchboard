// The sheets the picture and touch checks open.

/** A sheet over a page: where it is, and what to press, in turn. With a ? in front, only if it's there. */
export const SHEETS = {
  gallery: ['/', '.board-act-add'],
  widget: ['/', '.board-act-add', '.gallery-card button:has(strong:text("Notes"))'],
  // A screen of one column has one size, so there the card goes straight onto the board.
  numbers: ['/', '.board-act-add', '.gallery-card button:has(strong:text("API numbers"))', '?.size-add'],
  editor: ['/', 'button[aria-label="Arrange board"]', '#w-upcoming .cell-settings'],
  'board-look': ['/', 'button[aria-label="Arrange board"]', '.board-tools-toggle', '#board-tools button:text-is("Look")'],
  versions: ['/', 'button[aria-label="Arrange board"]', '.board-tools-toggle', 'button:text-is("Saved versions")'],
  // Beside the tabs on a wide screen, in the menu on a phone.
  'new-board': ['/', '.board-new, .board-menu-open', '?.board-menu-item:text-is("New board")'],
  header: ['/', '.board-menu-open', '.board-menu-item:text-is("Edit header")'],
  help: ['/', '.topbar-help'],
  more: ['/', 'nav button:has-text("More")'],
  customize: ['/server', 'button:text-is("Customize")'],
  mutes: ['/monitor', '.mon-mute'],
  import: ['/settings?tab=connections&part=apps', 'button:text-is("Import from Homepage")'],
  service: ['/apps?service=plex'],
  'add-app': ['/apps?add=1'],
  'edit-app': ['/apps?app=Immich'],
  'whats-new': ['/settings', '.version-line'],
};
/** Sheets that open on one kind of screen only. */
export const HERE = { help: ['desktop'], more: ['phone'] };

/** From the page a sheet belongs to. */
export async function openSheet(page, name) {
  for (const press of SHEETS[name].slice(1)) {
    const at = page.locator(press.replace(/^\?/, '')).locator('visible=true').first();
    if (press.startsWith('?') && !(await at.waitFor({ timeout: 1_500 }).then(() => true, () => false))) continue;
    await at.click({ timeout: 10_000 });
  }
  await page.locator('[role="dialog"]').first().waitFor({ timeout: 10_000 });
}
