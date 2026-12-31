// When a Keepreel server is online, put its address here, such as
// 'https://keepreel.com'. Links are then downloaded right on this page.
// While it is empty, a pasted link opens in the Keepreel app.
const SERVER = '';

const APPS = {
  android: { name: 'Android', file: 'download/Keepreel-1.2.0.apk' },
  windows: { name: 'Windows', file: 'download/Keepreel-1.2.0.exe' },
};
const $ = (id) => document.getElementById(id);
const agent = navigator.userAgent;
const system = /android/i.test(agent) ? 'android' : /windows nt/i.test(agent) ? 'windows' : null;
const store = {
  get() { try { return localStorage.getItem('link'); } catch { return null; } },
  set(link) { try { localStorage.setItem('link', link); } catch { /* blocked */ } },
};

// ---------- Menu ----------

function menu(open) {
  $('menu').classList.toggle('show', open);
  $('burger').setAttribute('aria-expanded', open);
}
$('burger').onclick = () => menu(!$('menu').classList.contains('show'));
$('menu').onclick = () => menu(false);
addEventListener('keydown', (e) => { if (e.key === 'Escape') menu(false); });
document.addEventListener('click', (e) => { if (!e.target.closest('header')) menu(false); });

const links = [...document.querySelectorAll('#menu a')];
const seen = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    links.find((a) => a.hash === `#${target.id}`)?.classList.toggle('on', isIntersecting);
  }
}, { rootMargin: '-45% 0px -50%' });
links.forEach((a) => seen.observe(document.querySelector(a.hash)));
new IntersectionObserver(([entry], self) => {
  if (!entry.isIntersecting) return;
  entry.target.classList.add('go');
  self.disconnect();
}, { threshold: 0.6 }).observe(document.querySelector('.race'));

// ---------- Paste a link ----------

function findLink(text) {
  const found = text.match(/https?:\/\/[^\s<>"]+/i)?.[0]
    || text.split(/\s+/).filter((w) => /^[\w-]+(\.[\w-]+)+\/\S/.test(w)).map((w) => `https://${w}`)[0];
  const link = found?.replace(/[),.;!?'"]+$/, '');
  return link && URL.canParse(link) ? link : null;
}

function complain(text) {
  $('message').textContent = text || '';
  $('message').hidden = !text;
}

function openApp(link) {
  const target = `download?url=${encodeURIComponent(link)}`;
  location.href = system === 'android'
    ? `intent://${target}#Intent;scheme=keepreel;package=app.videodownloader;S.browser_fallback_url=${encodeURIComponent(`${location.origin}${location.pathname}?get#get`)};end`
    : `keepreel://${target}`;
}

function sheet(title, text) {
  $('sheet-title').textContent = title;
  $('sheet-text').textContent = text;
  for (const id of ['video', 'sizes', 'progress', 'app', 'open']) $(id).hidden = true;
  if (!$('sheet').open) $('sheet').showModal();
}

function withApp(link) {
  store.set(link);
  if (!system) {
    sheet('Keepreel is for Android and Windows', 'Open this page on an Android phone or a Windows PC to download your video.');
    return;
  }
  const app = APPS[system];
  sheet('Opening your video in Keepreel', 'Nothing happened? Then the app is not installed yet. Get it once, come back here, and open your video. Your link is saved.');
  $('app').hidden = $('open').hidden = false;
  $('app').href = app.file;
  $('app').querySelector('span').textContent = `Get the ${app.name} app`;
  $('open').onclick = () => openApp(link);
  openApp(link);
}

$('form').onsubmit = (e) => {
  e.preventDefault();
  const link = findLink($('url').value);
  if (!link) { complain('Paste the full link of the video first.'); $('url').focus(); return; }
  complain();
  if (SERVER) onThisPage(link);
  else withApp(link);
};
$('paste').onclick = async () => {
  try {
    const text = await navigator.clipboard.readText();
    if (!findLink(text)) { complain('No link found. Copy the link of the video first.'); return; }
    $('url').value = text.trim();
    complain();
    $('form').requestSubmit();
  } catch {
    $('url').focus();
    complain('Your browser did not allow it. Paste the link into the box yourself.');
  }
};
$('close').onclick = () => $('sheet').close();
$('sheet').onclick = (e) => { if (e.target === $('sheet')) $('sheet').close(); };

// Back on the page after installing the app
const kept = store.get();
if (kept && system) {
  $('kept').hidden = false;
  $('again').onclick = () => openApp(kept);
}
if (new URLSearchParams(location.search).has('get')) history.replaceState(null, '', `${location.pathname}#get`);

// ---------- Download on this page, with a server ----------

const problems = {
  invalid_url: 'That is not a valid link. Paste the full video link.',
  unsupported_site: 'This page does not know that site. The app may.',
  not_a_video: 'No video found at this link. Copy the link of the video itself.',
  login_required: 'This video is private or needs a login. Only public videos can be downloaded.',
  protected: 'This video is copy-protected and cannot be downloaded.',
  not_found: 'This video does not exist or was removed.',
  live: 'Live videos cannot be downloaded. Try again after it ends.',
  too_long: 'This video is too long for this page. Use the app.',
  too_large: 'This file is too large for this page. Choose a smaller size or use the app.',
  rate_limited: 'Too many attempts. Try again in a minute.',
  site_blocked: 'This site refuses our server right now. The app can still download it.',
  wait_for_download: 'Wait for your other download to finish first.',
  busy: 'Many people are downloading right now. Try again shortly, or use the app.',
  network: 'Our server cannot be reached. Use the app instead.',
};
let turn = 0; // a newer link, or closing the sheet, ends the older one
$('sheet').onclose = () => { turn++; };

async function ask(path, body) {
  let answer;
  try {
    answer = await fetch(SERVER + path, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch { throw new Error('network'); }
  const data = await answer.json().catch(() => ({}));
  if (!answer.ok) throw new Error(data.error || (answer.status === 422 ? 'invalid_url' : 'failed'));
  return data;
}

async function onThisPage(link) {
  const mine = ++turn;
  sheet('Finding your video', 'This takes a few seconds.');
  $('progress').removeAttribute('value');
  $('progress').hidden = false;
  try {
    const video = await ask('/api/info', { url: link });
    if (mine !== turn) return;
    sheet('Pick a quality', '');
    $('video').hidden = $('sizes').hidden = false;
    $('name').textContent = video.title;
    $('by').textContent = [video.author, video.site].filter(Boolean).join(', ');
    $('thumb').hidden = !video.thumbnail?.startsWith('https://');
    if (!$('thumb').hidden) $('thumb').src = video.thumbnail;
    const sizes = (video.qualities.length ? video.qualities : [null]).map((q) => ['video', q, q ? `${q}p` : 'Best quality']);
    $('sizes').replaceChildren(...[...sizes, ['audio', null, 'MP3']].map(([kind, quality, name]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = name;
      button.onclick = () => save(mine, video, kind, quality).catch((e) => failed(mine, link, e));
      return button;
    }));
  } catch (e) { failed(mine, link, e); }
}

async function save(mine, video, kind, quality) {
  sheet('Getting your video', '');
  $('video').hidden = $('progress').hidden = false;
  $('progress').removeAttribute('value');
  const { id } = await ask('/api/jobs', { url: video.url, kind, quality });
  while (mine === turn) {
    const job = await ask(`/api/jobs/${id}`);
    if (job.status === 'error') throw new Error(job.error);
    if (job.status === 'downloading') $('progress').value = job.progress;
    if (job.status === 'done') {
      sheet('Your video is ready', 'It is being saved in your Downloads folder.');
      $('app').hidden = false;
      $('app').href = `${SERVER}/api/jobs/${id}/file`;
      $('app').querySelector('span').textContent = `Save again (${(job.size / 1048576).toFixed(1)} MB)`;
      location.href = $('app').href;
      return;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
}

function failed(mine, link, error) {
  if (mine !== turn) return;
  if (system) withApp(link);
  const text = problems[error.message] || 'This page could not get the video. Try the app.';
  if (system) $('sheet-text').textContent = `${text} Trying the Keepreel app now.`;
  else sheet('That did not work', text);
}
