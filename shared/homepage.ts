// What an import from Homepage says it did, and what stayed behind and why.
// The server names things (server/homepage.ts) and the browser writes the
// sentences (web/components/HomepageImport.tsx). Never a value from a file.

export type NoteCode =
  /** Came along, a little different. */
  | 'renamed'
  | 'lifted'
  | 'cut'
  | 'credentials'
  | 'mixed'
  /** Already here, so left as it is. */
  | 'already'
  | 'board'
  /** Came along without one part. */
  | 'link'
  | 'icon'
  | 'container'
  | 'server'
  | 'ping'
  | 'cluster'
  | 'linkgroups'
  /** Stayed behind. */
  | 'keys'
  | 'widgets'
  | 'tabs'
  | 'nolink'
  | 'option'
  | 'layout'
  | 'absent'
  | 'empty'
  | 'settings'
  | 'info'
  | 'toomany'
  /** `n` entries in the file named that can't be read. */
  | 'odd';

export interface ImportNote {
  code: NoteCode;
  names?: string[];
  n?: number;
}

export interface HomepageSummary {
  /** New apps, by group in order. */
  apps: { group: string; apps: string[] }[];
  links: string[];
  /** Boards it makes, by name. */
  boards: string[];
  /** Tabs in the file, whether or not they become boards. */
  tabs: string[];
  /** The page's title, when there is one. */
  title?: string;
  /** Integrations its widgets were for, by Patchboard id, that aren't connected here. */
  integrations: string[];
  notes: ImportNote[];
  saved?: boolean;
}
