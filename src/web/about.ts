import { version } from '../../package.json';
import { APP_NAME } from '../brand';
import { t } from './i18n';

// The last lines of Settings: which version this server runs, who made it, and where it comes from.
const AUTHOR = 'Jacob Hung', WEBSITE = 'https://jacobhung.com/taskindex/', SOURCE = 'https://github.com/jacobhungcom/taskindex';
const link = (url: string, text: string) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${text}</a>`;
export const aboutMarkup = () => `<footer class="settings-about"><p>${t('about.line', {app: APP_NAME, version, author: AUTHOR})}</p><p>${link(WEBSITE, t('about.website'))}${link(SOURCE, 'GitHub')}</p></footer>`;
