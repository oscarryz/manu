// The settings typed in the popup. Chrome keeps them, token included.
export const DEFAULTS = {
  token: '',
  owner: 'oscarryz',
  repo: 'manu',
  branch: 'gh-pages',
  siteUrl: 'https://oscarryz.com',
};
export const getConfig = () => chrome.storage.sync.get(DEFAULTS);
