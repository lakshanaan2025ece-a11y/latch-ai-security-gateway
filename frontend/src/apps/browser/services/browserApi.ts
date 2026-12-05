import { latchApi } from "../../../services/api";

export const browserApi = {
  getCatalog: () => latchApi.getBrowserCatalog(),
  navigate: (url: string, objective?: string) => latchApi.browserNavigate(url, objective),
  extract: (url: string, objective?: string) => latchApi.browserExtract(url, objective),
  search: (query: string) => latchApi.browserSearch(query),
};
