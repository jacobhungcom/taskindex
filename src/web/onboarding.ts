// First-run guide: five steps shown once per account (GET/PUT /v1/onboarding), reopened from
// Settings › Guide or the command palette. It lives in its own element outside #app so the main
// render() never redraws it, and it swallows keys while open so the app's shortcuts stay quiet.
import { getLanguage, t } from './i18n';
import { esc } from './html';

type Api = (path: string, init?: RequestInit) => Promise<Response>;

// Each step shows one or more pictures of the whole web app with numbered rings on what to click,
// made by scripts/onboarding-shots.mjs; run it again after changing a screen the guide shows.
// Next walks through a step's pictures before moving on. Light and dark copies follow the theme.
// A phone has its own pictures: the details cover the screen, so converting takes three.
const DESKTOP_FRAMES = [['1'], ['2a', '2b'], ['3a', '3b', '3c'], ['4a', '4b'], ['5a', '5b']];
const PHONE_FRAMES = [['1'], ['2a', '2b', '2c'], ['3a', '3b', '3c'], ['4a', '4b'], ['5a', '5b']];
const onPhone = () => matchMedia('(max-width: 600px)').matches;
let FRAMES = DESKTOP_FRAMES;
// Steps whose text names the sidebar get a phone version that names the tab bar instead.
const PHONE_TEXT = [2, 3, 5];
const STEPS = DESKTOP_FRAMES.length;
const dark = () => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim().toLowerCase() === '#1c1c1e';
function art(step: number, frame: number): string {
  const src = `/app/onboarding/${getLanguage()}-${dark() ? 'dark' : 'light'}${FRAMES === PHONE_FRAMES ? '-phone' : ''}-${FRAMES[step][frame]}.webp`;
  return `<a class="onboarding-shot-link" href="${src}" target="_blank" rel="noopener"><img class="onboarding-shot" src="${src}" alt="" draggable="false"></a>`;
}

// The numbered parts (①, ②…) of a step's text become a list that matches the rings in the picture.
function steps(text: string): string {
  const [intro, ...parts] = text.split(/(?=[①-⑨])/);
  const clean = (part: string) => esc(part.trim().replace(/[，,；;]$/, ''));
  return `${intro.trim() ? `<p id="onboarding-body">${clean(intro)}</p>` : ''}${parts.length ? `<ol class="onboarding-list"${intro.trim() ? '' : ' id="onboarding-body"'}>${parts.map(part => `<li>${clean(part)}</li>`).join('')}</ol>` : ''}`;
}

export function installOnboarding(api: Api) {
  let host: HTMLElement | null = null, step = 0, frame = 0, returnFocus: HTMLElement | null = null;
  const draw = () => {
    if (!host) return;
    const frames = FRAMES[step].length, last = step === STEPS - 1 && frame === frames - 1, n = step + 1;
    const dots = Array.from({length: STEPS}, (_, i) => `<span class="onboarding-dot${i === step ? ' on' : ''}"></span>`).join('');
    host.innerHTML = `<div class="modal-scrim onboarding-scrim"><section class="onboarding" role="dialog" aria-modal="true" aria-labelledby="onboarding-title" aria-describedby="onboarding-body">
<div class="onboarding-top"><span class="onboarding-step">${n} / ${STEPS}</span>${last ? '' : `<button type="button" class="text-button onboarding-skip" data-onboarding="skip">${esc(t('onboarding.skip'))}</button>`}</div>
<div class="onboarding-main"><div class="onboarding-media"><div class="onboarding-art" aria-hidden="true">${art(step, frame)}</div>
${frames > 1 ? `<div class="onboarding-frames">${FRAMES[step].map((_, i) => `<button type="button" class="onboarding-frame${i === frame ? ' on' : ''}" data-onboarding-frame="${i}" >${esc(t('onboarding.screen'))} ${i + 1}</button>`).join('')}</div>` : ''}
</div><div class="onboarding-text"><h2 id="onboarding-title">${esc(t(`onboarding.title${n}`))}</h2>
${steps(t(FRAMES === PHONE_FRAMES && PHONE_TEXT.includes(n) ? `onboarding.body${n}Phone` : `onboarding.body${n}`))}
${last ? `<p class="onboarding-hint">${esc(t('onboarding.again'))}</p>` : ''}</div></div>
<div class="onboarding-foot"><div class="onboarding-dots" aria-hidden="true">${dots}</div><span class="onboarding-keys"><kbd>←</kbd> <kbd>→</kbd> ${esc(t('onboarding.keys'))}</span>
${step || frame ? `<button type="button" class="onboarding-back" data-onboarding="back">${esc(t('onboarding.back'))}</button>` : ''}<button type="button" class="primary onboarding-next" data-onboarding="${last ? 'done' : 'next'}">${esc(t(last ? 'onboarding.done' : 'onboarding.next'))}</button></div>
</section></div>`;
    host.querySelector<HTMLButtonElement>('.onboarding-next')?.focus();
  };
  const close = () => {
    if (!host) return;
    host.remove(); host = null;
    window.removeEventListener('keydown', onKey, true);
    void api('/v1/onboarding', {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({seen: true})}).catch(() => {});
    returnFocus?.focus?.();
  };
  const move = (delta: number) => {
    const nextFrame = frame + delta;
    if (nextFrame >= 0 && nextFrame < FRAMES[step].length) { frame = nextFrame; draw(); return; }
    const next = step + delta;
    if (next < 0) return;
    if (next >= STEPS) { close(); return; }
    step = next; frame = delta > 0 ? 0 : FRAMES[next].length - 1; draw();
  };
  const onKey = (event: KeyboardEvent) => {
    if (!host) return;
    if (event.key === 'Tab') {
      const items = [...host.querySelectorAll<HTMLElement>('button')], first = items[0], end = items.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); end?.focus(); }
      else if (!event.shiftKey && document.activeElement === end) { event.preventDefault(); first?.focus(); }
      event.stopImmediatePropagation(); return;
    }
    if (event.key === 'Enter' || event.key === ' ') { event.stopImmediatePropagation(); return; }
    event.stopImmediatePropagation(); event.preventDefault();
    if (event.key === 'Escape') close();
    else if (event.key === 'ArrowRight') move(1);
    else if (event.key === 'ArrowLeft') move(-1);
  };
  const open = () => {
    if (host) return;
    returnFocus = document.activeElement as HTMLElement | null;
    FRAMES = onPhone() ? PHONE_FRAMES : DESKTOP_FRAMES; step = 0; frame = 0; host = document.createElement('div'); host.id = 'onboarding';
    host.addEventListener('click', event => {
      const pick = (event.target as HTMLElement).closest<HTMLElement>('[data-onboarding-frame]')?.dataset.onboardingFrame;
      if (pick !== undefined) { frame = Number(pick); draw(); return; }
      const action = (event.target as HTMLElement).closest<HTMLElement>('[data-onboarding]')?.dataset.onboarding;
      if (action === 'skip' || action === 'done') close(); else if (action === 'next') move(1); else if (action === 'back') move(-1);
    });
    document.body.appendChild(host);
    window.addEventListener('keydown', onKey, true);
    draw();
  };
  // Automated browsers skip the first-run guide so existing e2e flows are untouched; e2e that test
  // the guide set localStorage gtd-e2e-onboarding=1.
  const firstRun = async () => {
    let forced = false;
    try { forced = localStorage.getItem('gtd-e2e-onboarding') === '1'; } catch { /* private storage */ }
    if (navigator.webdriver && !forced) return;
    try { const response = await api('/v1/onboarding'); if (response.ok && !(await response.json() as {seen?: boolean}).seen) open(); } catch { /* offline: try next launch */ }
  };
  return {open, firstRun, isOpen: () => !!host};
}
