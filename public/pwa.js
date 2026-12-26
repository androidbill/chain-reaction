// Installing the app, and keeping the installed copy up to date.
import { APP_VERSION } from './version.js';

const CHECK_EVERY = 5 * 60 * 1000;
const SNOOZE = 3 * 24 * 3600 * 1000;
let hooks = { canReload: () => true, beforeReload() {}, onInstallChange() {}, toast() {} };
let prompt = null; // Chrome/Edge/Android hand us this; iOS never does
let pending = null; // newer version waiting for a safe moment
let reloading = false;
let atHome = false;

const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isInstalled = () => window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches
  || navigator.standalone === true;

export const canOfferInstall = () => !isInstalled() && (!!prompt || isIOS());

/** Show or hide the install card. It only ever appears on the home screen. */
export function offerInstall(home) {
  const card = document.getElementById('install');
  atHome = !!home;
  const snoozed = Date.now() - Number(localStorage.getItem('cr_install_snooze') || 0) < SNOOZE;
  card.hidden = !(atHome && canOfferInstall() && !snoozed);
  if (isIOS() && !prompt) {
    document.getElementById('install-text').textContent = 'Tap the Share button, then “Add to Home Screen”.';
    card.querySelector('[data-act=install]').hidden = true;
  }
}

export function snoozeInstall() {
  localStorage.setItem('cr_install_snooze', String(Date.now()));
  document.getElementById('install').hidden = true;
}

export async function promptInstall() {
  if (!prompt) {
    hooks.toast(isIOS() ? 'Tap Share, then “Add to Home Screen”' : 'Use your browser menu to install');
    return;
  }
  const event = prompt;
  prompt = null; // each event can only be used once
  event.prompt();
  const { outcome } = await event.userChoice;
  if (outcome !== 'accepted') localStorage.setItem('cr_install_snooze', String(Date.now()));
  document.getElementById('install').hidden = true;
  hooks.onInstallChange();
}

async function latestVersion() {
  try {
    const res = await fetch(`version.js?nocache=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.text()).match(/APP_VERSION\s*=\s*'([^']+)'/)?.[1] || null;
  } catch {
    return null; // offline
  }
}

/** Fetch everything fresh, then reload. Also the manual "Refresh" button. */
export async function refreshApp(version) {
  if (reloading) return;
  if (!navigator.onLine) { hooks.toast('You are offline'); return; }
  reloading = true;
  hooks.toast('Updating…');
  const target = version || (await latestVersion()) || APP_VERSION;
  try {
    // The browser's own cache can hold files for ten minutes, so re-request
    // every file we know about before reloading.
    const urls = new Set([location.pathname]);
    for (const name of await caches.keys()) {
      for (const req of await (await caches.open(name)).keys()) urls.add(req.url);
      await caches.delete(name);
    }
    await Promise.all([...urls].map((u) => fetch(u, { cache: 'reload' }).catch(() => {})));
    // Registering under the new version makes the worker download its own list too.
    const reg = await navigator.serviceWorker?.register(`sw.js?v=${target}`);
    const worker = reg?.installing || reg?.waiting;
    if (worker) {
      await new Promise((done) => {
        worker.addEventListener('statechange', () => { if (worker.state === 'activated' || worker.state === 'redundant') done(); });
        setTimeout(done, 8000);
      });
    }
  } catch { /* reload regardless */ }
  hooks.beforeReload();
  location.reload();
}

export function applyWhenSafe() {
  if (!pending || reloading) return;
  // If a reload didn't deliver this version, don't loop; offer the button instead.
  if (sessionStorage.getItem('cr_tried') === pending) { document.getElementById('update').hidden = false; return; }
  if (!hooks.canReload()) return;
  sessionStorage.setItem('cr_tried', pending);
  refreshApp(pending);
}

async function check() {
  const found = await latestVersion();
  if (!found || found === APP_VERSION) return;
  const news = pending !== found;
  pending = found;
  if (news && !hooks.canReload()) hooks.toast('Update ready. It installs when you leave this match.');
  applyWhenSafe();
}

export function initPwa(options) {
  hooks = { ...hooks, ...options };
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    prompt = e;
    if (atHome) offerInstall(true);
    hooks.onInstallChange();
  });
  window.addEventListener('appinstalled', () => {
    prompt = null;
    document.getElementById('install').hidden = true;
    hooks.onInstallChange();
  });
  navigator.serviceWorker?.register(`sw.js?v=${APP_VERSION}`).catch(() => {});
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  window.addEventListener('online', check);
  setInterval(check, CHECK_EVERY);
  check();
}
