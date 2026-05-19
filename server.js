const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
app.use(express.json({ limit: '10mb' }));

const PORT = process.env.PORT || 3000;
const DOCS_DIR  = path.join(__dirname, 'pages');
const HOSTED_DIR = path.join(__dirname, 'hosted');   // fichiers éphémères actifs
const BACKUP_DIR = path.join(__dirname, 'backup');   // archives (inaccessibles publiquement)
const META_FILE  = path.join(__dirname, 'hosted.json');
const SITE_TITLE = process.env.SITE_TITLE || 'Docs';
const SITE_SUBTITLE = process.env.SITE_SUBTITLE || '';

const TTL_ACTIVE = 24 * 60 * 60 * 1000;  // 24h en ms
const TTL_BACKUP = 7  * 24 * 60 * 60 * 1000; // 7j en ms

// ── Ephemeral store ────────────────────────────────────────────────────────────
function loadMeta() {
  try { return JSON.parse(fs.readFileSync(META_FILE, 'utf8')); } catch { return {}; }
}
function saveMeta(data) { fs.writeFileSync(META_FILE, JSON.stringify(data, null, 2)); }

function genId() { return crypto.randomBytes(5).toString('hex'); } // 10 chars

function cleanupHosted() {
  const meta = loadMeta();
  const now = Date.now();
  let changed = false;
  for (const [id, entry] of Object.entries(meta)) {
    const activeFile = path.join(HOSTED_DIR, id + '.html');
    if (!entry.archivedAt && now > entry.expiresAt) {
      // Move to backup
      if (fs.existsSync(activeFile)) {
        const dest = path.join(BACKUP_DIR, id + '.html');
        fs.renameSync(activeFile, dest);
      }
      meta[id].archivedAt = now;
      changed = true;
    }
    // Delete backup after 7j
    if (entry.archivedAt && now > entry.archivedAt + TTL_BACKUP) {
      const backupFile = path.join(BACKUP_DIR, id + '.html');
      if (fs.existsSync(backupFile)) fs.unlinkSync(backupFile);
      delete meta[id];
      changed = true;
    }
  }
  if (changed) saveMeta(meta);
}

// Run cleanup every hour
setInterval(cleanupHosted, 60 * 60 * 1000);

// ── File tree ─────────────────────────────────────────────────────────────────
function buildTree(dir, base = '') {
  let items = [];
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
  catch { return items; }
  entries.sort((a, b) => {
    if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
    return a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' });
  });
  for (const e of entries) {
    if (e.name.startsWith('.') || e.name.startsWith('_')) continue;
    const rel = base ? base + '/' + e.name : e.name;
    if (e.isDirectory()) {
      const children = buildTree(path.join(dir, e.name), rel);
      if (children.length) items.push({ type: 'dir', name: e.name, path: rel, children });
    } else if (/\.(html|htm)$/.test(e.name)) {
      const label = e.name.replace(/\.(html|htm)$/, '').replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
      items.push({ type: 'file', name: e.name, label, path: rel });
    }
  }
  return items;
}

function treeHTML(items) {
  if (!items.length) return '';
  let h = '<ul>';
  for (const item of items) {
    if (item.type === 'dir') {
      h += `<li class="nav-dir">
        <button class="nav-dir-btn" aria-expanded="true">
          <svg class="icon-dir" viewBox="0 0 16 16" fill="none"><path d="M1.75 4.5h12.5c.55 0 1 .45 1 1v7.25c0 .55-.45 1-1 1H1.75c-.55 0-1-.45-1-1V2.75c0-.55.45-1 1-1H5.5l1.25 1.75H1.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>
          <span>${item.name}</span>
          <svg class="chevron" viewBox="0 0 16 16" fill="none"><path d="M6 4l4 4-4 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
        <div class="nav-dir-children">${treeHTML(item.children)}</div>
      </li>`;
    } else {
      h += `<li class="nav-file">
        <a href="/view/${item.path}" class="nav-link" data-path="${item.path}">
          <svg class="icon-file" viewBox="0 0 16 16" fill="none"><path d="M3 1.75C3 .784 3.784 0 4.75 0h5.336c.464 0 .909.184 1.237.513l2.914 2.914c.329.329.513.773.513 1.237v9.586A1.75 1.75 0 0113 16H4.75A1.75 1.75 0 013 14.25V1.75z" fill="currentColor" opacity=".2"/><path d="M3 1.75C3 .784 3.784 0 4.75 0h5.336c.464 0 .909.184 1.237.513l2.914 2.914c.329.329.513.773.513 1.237v9.586A1.75 1.75 0 0113 16H4.75A1.75 1.75 0 013 14.25V1.75z" stroke="currentColor" stroke-width="1.1" fill="none"/></svg>
          ${item.label}
        </a>
      </li>`;
    }
  }
  h += '</ul>';
  return h;
}

// ── HTML shell ────────────────────────────────────────────────────────────────
const CSS = `
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
:root{
  --bg:#0d0f14;--surface:#141720;--surface-2:#1c2030;--surface-3:#232840;
  --border:rgba(255,255,255,.07);--text:#e8eaf6;--muted:#6b7399;--faint:#3a4070;
  --accent:#7c9dff;--accent-glow:rgba(124,157,255,.15);
  --green:#4dd9ac;--sidebar:260px;--header:54px;
  --font:-apple-system,BlinkMacSystemFont,'Segoe UI','Inter',system-ui,sans-serif;
  --mono:'JetBrains Mono','Fira Code','Cascadia Code',monospace;
}
html,body{height:100%;font-family:var(--font);background:var(--bg);color:var(--text);-webkit-font-smoothing:antialiased}
/* Header */
.header{
  position:fixed;top:0;left:0;right:0;height:var(--header);z-index:100;
  background:rgba(13,15,20,.85);backdrop-filter:blur(20px);
  border-bottom:1px solid var(--border);
  display:flex;align-items:center;padding:0 20px;gap:16px;
}
.header-logo{
  display:flex;align-items:center;gap:10px;
  font-size:15px;font-weight:700;letter-spacing:-.03em;color:var(--text);
  text-decoration:none;white-space:nowrap;
}
.header-logo .dot{width:8px;height:8px;border-radius:50%;background:var(--accent);box-shadow:0 0 8px var(--accent)}
.header-subtitle{font-size:12px;color:var(--muted);font-weight:400;padding-left:14px;border-left:1px solid var(--border)}
.header-right{margin-left:auto;display:flex;align-items:center;gap:8px}
.header-count{font-size:11px;color:var(--muted);background:var(--surface-2);padding:3px 10px;border-radius:20px;border:1px solid var(--border)}
/* Layout */
.shell{display:flex;padding-top:var(--header);height:100vh}
/* Sidebar */
.sidebar{
  width:var(--sidebar);min-width:var(--sidebar);height:100%;overflow-y:auto;
  background:var(--surface);border-right:1px solid var(--border);
  padding:12px 0 32px;position:fixed;top:var(--header);bottom:0;left:0;
}
.sidebar::-webkit-scrollbar{width:4px}
.sidebar::-webkit-scrollbar-thumb{background:var(--faint);border-radius:2px}
.sidebar-section{padding:16px 16px 4px;font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--faint)}
/* Nav */
.sidebar ul{list-style:none}
.nav-file{margin:1px 8px}
.nav-link{
  display:flex;align-items:center;gap:9px;
  padding:7px 10px;border-radius:8px;font-size:13px;color:var(--muted);
  text-decoration:none;transition:all .15s;cursor:pointer;
}
.nav-link:hover{background:var(--surface-2);color:var(--text)}
.nav-link.active{background:var(--accent-glow);color:var(--accent);font-weight:500}
.icon-file{width:14px;height:14px;flex-shrink:0;opacity:.5;color:var(--muted)}
.nav-link.active .icon-file{opacity:.9;color:var(--accent)}
/* Dir */
.nav-dir{margin:4px 0 2px}
.nav-dir-btn{
  display:flex;align-items:center;gap:8px;width:100%;
  padding:5px 16px;background:none;border:none;cursor:pointer;
  font-size:11px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;
  color:var(--muted);transition:color .15s;
}
.nav-dir-btn:hover{color:var(--text)}
.icon-dir{width:13px;height:13px;flex-shrink:0;color:var(--faint)}
.chevron{width:12px;height:12px;margin-left:auto;transition:transform .2s;color:var(--faint)}
.nav-dir-btn[aria-expanded="false"] .chevron{transform:rotate(-90deg)}
.nav-dir-children{padding-left:6px}
.nav-dir-children ul{border-left:1px solid var(--border);margin-left:18px}
/* Main */
.main{margin-left:var(--sidebar);flex:1;display:flex;flex-direction:column;height:100%;min-width:0}
/* Welcome */
.welcome{
  flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;
  gap:16px;padding:60px 40px;text-align:center;
}
.welcome-icon{font-size:56px;line-height:1;filter:drop-shadow(0 8px 24px rgba(124,157,255,.3))}
.welcome h2{font-size:28px;font-weight:700;letter-spacing:-.03em;color:var(--text)}
.welcome p{font-size:14px;color:var(--muted);line-height:1.7;max-width:380px}
.welcome-hint{
  display:flex;align-items:center;gap:8px;margin-top:8px;
  font-size:12px;color:var(--faint);background:var(--surface);
  padding:8px 16px;border-radius:20px;border:1px solid var(--border);
}
/* Breadcrumb */
.breadcrumb{
  display:flex;align-items:center;gap:6px;padding:10px 24px;
  background:var(--surface);border-bottom:1px solid var(--border);
  font-size:12px;color:var(--muted);
}
.breadcrumb a{color:var(--muted);text-decoration:none;transition:color .15s}
.breadcrumb a:hover{color:var(--text)}
.breadcrumb .sep{opacity:.3;font-size:10px}
.breadcrumb .cur{color:var(--text);font-weight:500}
/* Iframe */
iframe{flex:1;width:100%;border:none;background:#fff}
/* Empty */
.empty{padding:60px 24px;text-align:center;color:var(--muted);font-size:14px}
`;

const JS = `
// Folder toggle
document.querySelectorAll('.nav-dir-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const expanded = btn.getAttribute('aria-expanded') === 'true';
    btn.setAttribute('aria-expanded', String(!expanded));
    const children = btn.nextElementSibling;
    children.style.display = expanded ? 'none' : '';
  });
});
// Active link
const cur = location.pathname;
document.querySelectorAll('.nav-link').forEach(a => {
  if (a.getAttribute('href') === cur) {
    a.classList.add('active');
    // Open parent dir
    let p = a.closest('.nav-dir-children');
    while (p) {
      p.style.display = '';
      const btn = p.previousElementSibling;
      if (btn) btn.setAttribute('aria-expanded', 'true');
      p = p.parentElement?.closest('.nav-dir-children');
    }
  }
});
`;

function breadcrumb(filePath) {
  const parts = filePath.split('/');
  let html = `<a href="/">Accueil</a>`;
  let acc = '';
  for (let i = 0; i < parts.length; i++) {
    acc += (i ? '/' : '') + parts[i];
    const isLast = i === parts.length - 1;
    const label = parts[i].replace(/\.(html|htm)$/, '').replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    html += `<span class="sep">›</span>` + (isLast ? `<span class="cur">${label}</span>` : `<a href="/view/${acc}">${label}</a>`);
  }
  return html;
}

function countFiles(tree) {
  let n = 0;
  for (const item of tree) {
    if (item.type === 'file') n++;
    else n += countFiles(item.children);
  }
  return n;
}

function page(sidebar, body, extraHead = '') {
  const tree = buildTree(DOCS_DIR);
  const count = countFiles(tree);
  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${SITE_TITLE}</title>
<style>${CSS}</style>
${extraHead}
</head>
<body>
<header class="header">
  <a href="/" class="header-logo"><span class="dot"></span>${SITE_TITLE}</a>
  ${SITE_SUBTITLE ? `<span class="header-subtitle">${SITE_SUBTITLE}</span>` : ''}
  <div class="header-right">
    <span class="header-count">${count} document${count > 1 ? 's' : ''}</span>
  </div>
</header>
<div class="shell">
  <nav class="sidebar">
    <div class="sidebar-section">Pages</div>
    ${sidebar || '<div class="empty">Aucun document</div>'}
  </nav>
  <div class="main">${body}</div>
</div>
<script>${JS}</script>
</body>
</html>`;
}

// ── Routes ────────────────────────────────────────────────────────────────────
app.get('/', (req, res) => {
  const tree = buildTree(DOCS_DIR);
  const sidebar = treeHTML(tree);
  const body = `<div class="welcome">
    <div class="welcome-icon">📚</div>
    <h2>${SITE_TITLE}</h2>
    <p>${SITE_SUBTITLE || 'Sélectionne un document dans le panneau de gauche pour commencer la lecture.'}</p>
    <div class="welcome-hint">
      <svg viewBox="0 0 16 16" width="14" height="14" fill="none"><path d="M8 1a7 7 0 100 14A7 7 0 008 1zM7 5.75a.75.75 0 011.5 0v3.5a.75.75 0 01-1.5 0v-3.5zm.75 6.5a.75.75 0 110-1.5.75.75 0 010 1.5z" fill="currentColor"/></svg>
      Dépose tes fichiers HTML dans le dossier <code style="font-family:var(--mono);font-size:11px;background:var(--surface-3);padding:1px 6px;border-radius:4px">pages/</code>
    </div>
  </div>`;
  res.send(page(sidebar, body));
});

app.get('/view/*', (req, res) => {
  const filePath = req.params[0];
  const absPath = path.join(DOCS_DIR, filePath);
  if (!absPath.startsWith(DOCS_DIR + path.sep) && absPath !== DOCS_DIR) return res.status(403).end();
  if (!fs.existsSync(absPath)) return res.status(404).send(page(treeHTML(buildTree(DOCS_DIR)), `<div class="empty">Document introuvable.</div>`));
  const tree = buildTree(DOCS_DIR);
  const body = `<div class="breadcrumb">${breadcrumb(filePath)}</div><iframe src="/raw/${filePath}" title="Document"></iframe>`;
  res.send(page(treeHTML(tree), body));
});

app.get('/raw/*', (req, res) => {
  const filePath = req.params[0];
  const absPath = path.join(DOCS_DIR, filePath);
  if (!absPath.startsWith(DOCS_DIR + path.sep) && absPath !== DOCS_DIR) return res.status(403).end();
  if (!fs.existsSync(absPath)) return res.status(404).end();
  res.sendFile(absPath);
});

// ── Ephemeral hosting routes ──────────────────────────────────────────────────

// POST /host — { html: '<html...>', label?: 'mon-doc' }
// Returns { id, url, expiresAt }
app.post('/host', (req, res) => {
  const { html, label } = req.body || {};
  if (!html || typeof html !== 'string') return res.status(400).json({ error: 'html required' });
  cleanupHosted();
  const id = genId();
  const expiresAt = Date.now() + TTL_ACTIVE;
  const filePath = path.join(HOSTED_DIR, id + '.html');
  fs.writeFileSync(filePath, html, 'utf8');
  const meta = loadMeta();
  meta[id] = { id, label: label || id, createdAt: Date.now(), expiresAt, archivedAt: null };
  saveMeta(meta);
  res.json({ id, url: `/h/${id}`, expiresAt: new Date(expiresAt).toISOString(), label: meta[id].label });
});

// GET /h/:id — serve active file (public, 24h)
app.get('/h/:id', (req, res) => {
  cleanupHosted();
  const id = req.params.id.replace(/[^a-f0-9]/gi, '');
  const meta = loadMeta();
  const entry = meta[id];
  if (!entry) return res.status(404).send('<h1>404 — Lien expiré ou invalide</h1>');
  if (entry.archivedAt) return res.status(410).send('<h1>410 — Ce lien a expiré (archivé)</h1><p>Accessible via le serveur uniquement.</p>');
  if (Date.now() > entry.expiresAt) {
    cleanupHosted();
    return res.status(410).send('<h1>410 — Ce lien a expiré</h1>');
  }
  const filePath = path.join(HOSTED_DIR, id + '.html');
  if (!fs.existsSync(filePath)) return res.status(404).end();
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('X-Expires-At', new Date(entry.expiresAt).toISOString());
  res.sendFile(filePath);
});

// GET /backup/:id — admin access to archived (not linked anywhere public)
app.get('/backup/:id', (req, res) => {
  const id = req.params.id.replace(/[^a-f0-9]/gi, '');
  const filePath = path.join(BACKUP_DIR, id + '.html');
  if (!fs.existsSync(filePath)) return res.status(404).send('Not found or purged');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.sendFile(filePath);
});

// GET /api/hosted — list all entries (active + archived)
app.get('/api/hosted', (req, res) => {
  cleanupHosted();
  const meta = loadMeta();
  const entries = Object.values(meta).map(e => ({
    ...e,
    isActive: !e.archivedAt && Date.now() < e.expiresAt,
    url: e.archivedAt ? `/backup/${e.id}` : `/h/${e.id}`,
    ttlMs: e.archivedAt ? null : Math.max(0, e.expiresAt - Date.now()),
  }));
  res.json(entries);
});

// ── Start ─────────────────────────────────────────────────────────────────────
for (const dir of [DOCS_DIR, HOSTED_DIR, BACKUP_DIR]) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}
cleanupHosted();
app.listen(PORT, () => {
  console.log('DocServer on :%d  pages:%s', PORT, DOCS_DIR);
  console.log('Ephemeral hosting: POST /host  |  GET /h/:id  |  GET /api/hosted');
});
module.exports = app;
