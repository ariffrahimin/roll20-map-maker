import type { App } from '../app';
import { h } from './dom';
import { icon, type IconName } from './icons';
import { openPacksWindow } from './packsWindow';
import { openSettingsWindow } from './settingsWindow';

/** The bar on the left of My maps, where the tools are in the editor: the places to go, and the person at the bottom. */
export function buildSideBar(app: App, foot: HTMLElement): HTMLElement {
  const place = (name: IconName, label: string, action: string, onclick: () => void, more: Record<string, unknown> = {}) =>
    h('button.rail-button', { type: 'button', dataset: { action }, onclick, ...more }, icon(name, 22), h('span', {}, label));
  const maps = place('map', 'My maps', 'my-maps', () => maps.closest('.start-screen')?.querySelector('.frame-page')?.scrollTo({ top: 0 }), { 'aria-current': 'page' });
  maps.classList.add('active');
  return h('nav.side-rail', { 'aria-label': 'Cartogrim' },
    h('div.rail-tools', {}, maps, place('packs', 'Art packs', 'packs', () => openPacksWindow(app)), place('gear', 'Settings', 'settings', () => openSettingsWindow(app))), foot);
}
