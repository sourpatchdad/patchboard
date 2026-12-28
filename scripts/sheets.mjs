// The sheets the picture and touch checks open.

/** A sheet over a page: where it is, and what to press, in turn. */
export const SHEETS = {
  gallery: ['/', '.board-foot button:text-is("Add widget")'],
  widget: ['/', '.board-foot button:text-is("Add widget")', '.gallery-card button:not(:disabled)'],
  numbers: ['/', '.board-foot button:text-is("Add widget")', '.gallery-card button:has(strong:text("API numbers"))'],
  'new-board': ['/', 'button:text-is("New board")'],
  header: ['/', '.board-header-settings'],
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
  for (const press of SHEETS[name].slice(1)) await page.locator(press).locator('visible=true').first().click({ timeout: 10_000 });
  await page.locator('[role="dialog"]').first().waitFor({ timeout: 10_000 });
}
