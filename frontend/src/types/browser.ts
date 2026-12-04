export type PageEntry = {
  kind: 'start' | 'handoff';
  title: string;
  url: string;
};

export type BrowserTab = {
  id: string;
  history: PageEntry[];
  historyIndex: number;
};

export type RecentSite = {
  title: string;
  url: string;
};

export function currentEntry(tab: BrowserTab): PageEntry {
  return tab.history[tab.historyIndex];
}
