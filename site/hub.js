/* Opportunity Desk — Career hub page.
   Jobs, applications tracker, research notes, 24h news, offers and a planner.
   All data is local. Sending and applying stays with the user. */
(function () {
  'use strict';

  var TABS = [
    { id: 'jobs', label: 'Jobs' },
    { id: 'apps', label: 'Applications' },
    { id: 'research', label: 'Research' },
    { id: 'news', label: 'News' },
    { id: 'offers', label: 'Offers' },
    { id: 'planner', label: 'Planner' },
    { id: 'profile', label: 'Profile' }
  ];
  var STATUSES = ['saved', 'preparing', 'applied', 'interview', 'offer', 'rejected'];
  var STATUS_LABEL = { saved: 'Saved', preparing: 'Preparing', applied: 'Applied', interview: 'Interview', offer: 'Offer', rejected: 'Rejected' };

  var state = {
    tab: 'jobs', data: null, desk: null,
    jobs: null, jobsQuery: '', jobsBusy: false,
    news: null, newsQuery: '', newsBusy: false,
    researchBusy: false, drafts: {}
  };

  function $(sel, root) { return (root || document).querySelector(sel); }
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }

  function toast(msg, err) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.className = err ? 'err' : '';
    el.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { el.hidden = true; }, 3600);
  }

  async function api(path, opts) {
    var init = opts || {};
    if (init.body !== undefined) {
      init.headers = { 'Content-Type': 'application/json' };
      init.body = JSON.stringify(init.body);
    }
    var res = await fetch(path, init);
    var data = await res.json().catch(function () { return null; });
    if (!res.ok || (data && data.ok === false)) throw new Error((data && data.error) || ('Request failed (' + res.status + ')'));
    return data;
  }

  function fmtDate(iso) {
    if (!iso) return '';
    var t = Date.parse(iso);
    return isNaN(t) ? String(iso).slice(0, 10) : new Date(t).toISOString().slice(0, 10);
  }
  function fmtWhen(iso) {
    var t = Date.parse(iso);
    if (isNaN(t)) return '';
    var mins = Math.round((Date.now() - t) / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return mins + 'm ago';
    var h = Math.round(mins / 60);
    if (h < 24) return h + 'h ago';
    return fmtDate(iso);
  }
  function emptyState(title, text) {
    return '<div class="empty"><b>' + esc(title) + '</b><p>' + esc(text) + '</p></div>';
  }
  function val(id) { var el = $('#' + id); return el ? el.value.trim() : ''; }

  /* ---------- tabs + dispatch ---------- */
  function tabCount(id) {
    var d = state.data;
    if (!d) return 0;
    if (id === 'apps') return d.applications.length;
    if (id === 'offers') return d.offers.filter(function (o) { return o.expires !== 'past'; }).length;
    if (id === 'planner') return d.todos.filter(function (t) { return !t.done; }).length;
    if (id === 'research') return d.research.length;
    return 0;
  }

  function renderTabs() {
    $('#hubTabs').innerHTML = TABS.map(function (tab) {
      var n = tabCount(tab.id);
      return '<button class="htab" type="button" role="tab" data-htab="' + tab.id + '" aria-selected="' + (state.tab === tab.id ? 'true' : 'false') + '">' +
        tab.label + (n > 0 ? '<span class="n">' + n + '</span>' : '') + '</button>';
    }).join('');
  }

  function renderPanel() {
    if (!state.data) return;
    var html = '';
    if (state.tab === 'jobs') html = renderJobs();
    else if (state.tab === 'apps') html = renderApps();
    else if (state.tab === 'research') html = renderResearch();
    else if (state.tab === 'news') html = renderNews();
    else if (state.tab === 'offers') html = renderOffers();
    else if (state.tab === 'planner') html = renderPlanner();
    else html = renderProfile();
    $('#hubPanel').innerHTML = html;
  }

  async function load() {
    state.data = await api('/api/hub/state');
    renderTabs();
    renderPanel();
  }
  async function refreshDesk() {
    try { state.desk = await api('/api/state'); } catch (e) { /* deadlines are optional */ }
    if (state.tab === 'planner' && state.data) renderPanel();
  }

  /* ---------- jobs ---------- */
  function boardLinks(q) {
    var text = (q || '').trim();
    var slug = encodeURIComponent(text.toLowerCase().replace(/\s+/g, '-'));
    return [
      { name: 'Internshala', url: 'https://internshala.com/jobs/keyword-' + slug },
      { name: 'Unstop jobs', url: 'https://unstop.com/jobs' + (text ? '?search=' + encodeURIComponent(text) : '') },
      { name: 'Unstop hackathons', url: 'https://unstop.com/hackathons' + (text ? '?search=' + encodeURIComponent(text) : '') },
      { name: 'LinkedIn Jobs', url: 'https://www.linkedin.com/jobs/search/?keywords=' + encodeURIComponent(text) },
      { name: 'Apna', url: 'https://apna.co/jobs' + (text ? '?search=' + encodeURIComponent(text) : '') }
    ];
  }
  function boardsHtml(q, label) {
    return '<div class="board-row"><span class="lbl">' + esc(label || 'Open the same search on') + '</span>' +
      boardLinks(q).map(function (board) {
        return '<a class="board" href="' + esc(board.url) + '" target="_blank" rel="noopener noreferrer">' + esc(board.name) + ' ↗</a>';
      }).join('') + '</div>';
  }
  function trackedUrl(url) {
    return state.data.applications.some(function (app) { return app.url && app.url === url; });
  }
  function jobHtml(hit, index) {
    var tracked = trackedUrl(hit.url);
    var tags = hit.tags && hit.tags.length ? '<div class="chips">' + hit.tags.map(function (tag) { return '<span class="chip2">' + esc(tag) + '</span>'; }).join('') + '</div>' : '';
    return '<article class="job">' +
      '<div class="job-top"><span class="src-badge ok">' + esc(hit.source) + '</span><span class="meta">' + esc([hit.company, hit.location].filter(Boolean).join(' · ')) + '</span></div>' +
      '<h3>' + esc(hit.title) + '</h3>' +
      (hit.snippet ? '<p>' + esc(hit.snippet) + '</p>' : '') + tags +
      '<div class="job-actions">' +
        '<a class="btn btn-outline btn-sm" href="' + esc(hit.url) + '" target="_blank" rel="noopener noreferrer">Open original ↗</a>' +
        (tracked
          ? '<span class="chip2 ok">In your tracker ✓</span>'
          : '<button class="btn btn-primary btn-sm" type="button" data-action="track-job" data-i="' + index + '">Add to tracker</button>') +
      '</div>' +
    '</article>';
  }
  function renderJobs() {
    var q = state.jobsQuery || state.data.profile.targetRole || '';
    var html = '<div class="hcard">' +
      '<form id="jobForm" class="hsearch">' +
        '<div class="field"><label for="jobQ">Search jobs and internships</label><input id="jobQ" value="' + esc(q) + '" placeholder="e.g. backend intern, data analyst, react developer"></div>' +
        '<button class="btn btn-primary" type="submit"' + (state.jobsBusy ? ' disabled' : '') + '>' + (state.jobsBusy ? 'Searching…' : 'Find roles') + '</button>' +
      '</form>' +
      '<p class="hint">Searches the public feeds of Arbeitnow, Remotive and RemoteOK. For Internshala, Unstop, LinkedIn and Apna, use the direct search links below and add any role you like to your tracker.</p>' +
      boardsHtml(q) +
    '</div>';
    if (state.jobsBusy) return html + emptyState('Looking across the job boards…', 'This takes a few seconds.');
    if (!state.jobs) return html + emptyState('Search real roles.', 'Type a role, or save your target role in Profile first. Results from three public boards appear here.');
    html += '<div class="src-row">' + state.jobs.sources.map(function (src) {
      return '<span class="src-badge ' + (src.ok ? 'ok' : 'bad') + '">' + esc(src.source) + ' · ' + (src.ok ? src.count + ' found' : 'failed') + '</span>';
    }).join('') + '</div>';
    if (!state.jobs.hits.length) return html + emptyState('No roles matched that search.', 'Try fewer or more common words, or open a board link above.');
    return html + state.jobs.hits.map(jobHtml).join('') + '<div class="hcard">' + boardsHtml(state.jobs.query, 'Not enough? Open this search on') + '</div>' + '<div id="jobHits" hidden data-i="0"></div>';
  }

  /* ---------- applications ---------- */
  function appHtml(app) {
    var draft = state.drafts[app.id];
    return '<article class="app s-' + app.status + '" data-app="' + app.id + '">' +
      '<div class="app-top"><div><h3>' + esc(app.title) + '</h3><p class="meta">' + esc([app.company, app.location, app.source].filter(Boolean).join(' · ')) + ' · updated ' + esc(fmtWhen(app.updatedAt)) + '</p></div>' +
        '<label class="app-status"><span>Status</span><select data-action="app-status" data-id="' + app.id + '">' +
          STATUSES.map(function (s) { return '<option value="' + s + '"' + (s === app.status ? ' selected' : '') + '>' + STATUS_LABEL[s] + '</option>'; }).join('') +
        '</select></label></div>' +
      '<div class="app-fields">' +
        '<div class="field"><label>HR email (optional)</label><input data-action="app-contact" data-id="' + app.id + '" value="' + esc(app.contact) + '" placeholder="hr@company.com"></div>' +
        '<div class="field"><label>Notes</label><textarea rows="2" data-action="app-notes" data-id="' + app.id + '" placeholder="Recruiter name, date applied, next step">' + esc(app.notes) + '</textarea></div>' +
      '</div>' +
      '<div class="job-actions">' +
        '<button class="btn btn-primary btn-sm" type="button" data-action="make-draft" data-id="' + app.id + '">' + (draft ? 'Refresh HR email draft' : 'Write HR email draft') + '</button>' +
        (app.url ? '<a class="btn btn-outline btn-sm" href="' + esc(app.url) + '" target="_blank" rel="noopener noreferrer">Open role ↗</a>' : '') +
        '<button class="btn btn-outline btn-sm" type="button" data-action="delete-app" data-id="' + app.id + '">Remove</button>' +
      '</div>' +
      (draft ? draftHtml(app, draft) : '') +
    '</article>';
  }
  function draftHtml(app, draft) {
    var to = app.contact || '';
    var gmail = 'https://mail.google.com/mail/?view=cm&fs=1&to=' + encodeURIComponent(to) + '&su=' + encodeURIComponent(draft.subject) + '&body=' + encodeURIComponent(draft.body);
    var mailto = 'mailto:' + encodeURIComponent(to) + '?subject=' + encodeURIComponent(draft.subject) + '&body=' + encodeURIComponent(draft.body);
    var wa = 'https://wa.me/?text=' + encodeURIComponent(draft.subject + '\n\n' + draft.body);
    return '<div class="draftbox">' +
      '<div class="draft-head"><b>HR email draft</b><span class="meta">Nothing is sent until you copy it or open it in your mail app.</span></div>' +
      '<div class="field"><label>Subject</label><input readonly value="' + esc(draft.subject) + '"></div>' +
      '<div class="field"><label>Message</label><textarea readonly rows="10">' + esc(draft.body) + '</textarea></div>' +
      '<div class="job-actions">' +
        '<button class="btn btn-primary btn-sm" type="button" data-action="copy-draft" data-id="' + app.id + '">Copy message</button>' +
        '<a class="btn btn-outline btn-sm" href="' + esc(gmail) + '" target="_blank" rel="noopener noreferrer">Open Gmail compose ↗</a>' +
        '<a class="btn btn-outline btn-sm" href="' + esc(mailto) + '">Open mail app</a>' +
        '<a class="btn btn-outline btn-sm" href="' + esc(wa) + '" target="_blank" rel="noopener noreferrer">Share on WhatsApp ↗</a>' +
      '</div>' +
      (to ? '' : '<p class="hint">Tip: add the HR email above so the Gmail and WhatsApp links fill the address.</p>') +
    '</div>';
  }
  function renderApps() {
    var html = '<details class="hcard addbox"><summary>Add a role by hand</summary>' +
      '<form id="appForm"><div class="fgrid">' +
        '<div class="field"><label for="apTitle">Role title</label><input id="apTitle" placeholder="Backend Intern"></div>' +
        '<div class="field"><label for="apCompany">Company</label><input id="apCompany" placeholder="Acme Labs"></div>' +
        '<div class="field"><label for="apUrl">Role link</label><input id="apUrl" placeholder="https://…"></div>' +
        '<div class="field"><label for="apContact">HR email (optional)</label><input id="apContact" placeholder="hr@acme.com"></div>' +
        '<div class="field"><label for="apLocation">Location (optional)</label><input id="apLocation" placeholder="Remote / Bengaluru"></div>' +
        '<div class="field"><label for="apSource">Source (optional)</label><input id="apSource" placeholder="Internshala, referral, LinkedIn"></div>' +
      '</div><div class="job-actions"><button class="btn btn-primary" type="submit">Add to tracker</button></div></form></details>';
    var apps = state.data.applications;
    if (!apps.length) return html + emptyState('No tracked roles yet.', 'Add a role from Jobs or by hand. Track every step: saved, preparing, applied, interview, offer or rejected.');
    return html + '<p class="hint">' + apps.length + ' tracked role' + (apps.length === 1 ? '' : 's') + '. Change a status, add notes, then write the HR email draft. Nothing is applied to for you.</p>' + apps.map(appHtml).join('');
  }

  /* ---------- research ---------- */
  function noteHtml(note) {
    var points = note.points.length ? '<ul>' + note.points.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ul>' : '';
    var sources = note.sources.length ? '<div class="src-list">' + note.sources.map(function (s) {
      return '<a href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer">' + esc(s.title) + ' ↗</a>';
    }).join('') + '</div>' : '';
    return '<article class="note">' +
      '<div class="app-top"><div><h3>' + esc(note.topic) + '</h3><p class="meta">Saved ' + esc(fmtWhen(note.createdAt)) + ' · ' + note.sources.length + ' source(s)</p></div>' +
      '<button class="btn btn-outline btn-sm" type="button" data-action="delete-note" data-id="' + note.id + '">Remove</button></div>' +
      points + sources +
    '</article>';
  }
  function renderResearch() {
    var html = '<div class="hcard"><form id="researchForm" class="hsearch">' +
      '<div class="field"><label for="researchQ">Research a topic</label><input id="researchQ" placeholder="e.g. retrieval augmented generation, climate policy in India"></div>' +
      '<button class="btn btn-primary" type="submit"' + (state.researchBusy ? ' disabled' : '') + '>' + (state.researchBusy ? 'Reading sources…' : 'Research with sources') + '</button>' +
      '</form><p class="hint">Reads Wikipedia articles and a DuckDuckGo summary, then saves a note with key points and source links on this computer.</p></div>';
    var notes = state.data.research;
    if (!notes.length) return html + emptyState('No research notes yet.', 'Type a topic above. Each note keeps its summary, key points and source links for later.');
    return html + notes.map(noteHtml).join('');
  }

  /* ---------- news ---------- */
  function renderNews() {
    var q = state.newsQuery || '';
    var html = '<div class="hcard"><form id="newsForm" class="hsearch">' +
      '<div class="field"><label for="newsQ">Last 24 hours in tech (optional keyword)</label><input id="newsQ" value="' + esc(q) + '" placeholder="Leave empty for top stories, or type AI, robots, startups…"></div>' +
      '<button class="btn btn-primary" type="submit"' + (state.newsBusy ? ' disabled' : '') + '>' + (state.newsBusy ? 'Loading…' : 'Load 24h news') + '</button>' +
      '</form><p class="hint">Fresh stories from Hacker News in the last 24 hours, ranked by points.</p></div>';
    if (state.newsBusy) return html + emptyState('Fetching today\'s stories…', 'One moment.');
    if (!state.news) return html + emptyState('No news loaded yet.', 'Click "Load 24h news" to pull the last 24 hours.');
    if (!state.news.items.length) return html + emptyState('No stories found in the last 24 hours.', 'Try another keyword or clear the box.');
    return html + '<ol class="news-list">' + state.news.items.map(function (item, i) {
      return '<li class="news-item"><span class="news-n">' + (i + 1) + '</span><div>' +
        '<a href="' + esc(item.url) + '" target="_blank" rel="noopener noreferrer"><b>' + esc(item.title) + '</b></a>' +
        '<span class="meta">' + esc(item.source) + ' · ' + item.points + ' points · ' + item.comments + ' comments · ' + esc(fmtWhen(item.createdAt)) + '</span></div></li>';
    }).join('') + '</ol>';
  }
  async function runNews(q) {
    if (state.newsBusy) return;
    state.newsBusy = true;
    state.newsQuery = q;
    renderPanel();
    try {
      state.news = await api('/api/hub/news?q=' + encodeURIComponent(q));
    } catch (e) {
      toast(e.message || 'Could not load the news.', true);
    } finally {
      state.newsBusy = false;
      if (state.data) renderPanel();
    }
  }

  /* ---------- offers ---------- */
  function expiryText(o) {
    if (o.expires === 'none') return 'No expiry set';
    if (o.expires === 'past') return 'Expired ' + Math.abs(o.daysLeft) + ' day' + (Math.abs(o.daysLeft) === 1 ? '' : 's') + ' ago';
    if (o.daysLeft === 0) return 'Expires today';
    return 'Expires in ' + o.daysLeft + ' day' + (o.daysLeft === 1 ? '' : 's');
  }
  function offerHtml(o) {
    return '<article class="offer exp-' + o.expires + '">' +
      '<div class="offer-top"><div><h3>' + esc(o.title) + '</h3><p class="meta">' + esc([o.provider, o.category].filter(Boolean).join(' · ')) + '</p></div>' +
      '<span class="exp-chip">' + esc(expiryText(o)) + '</span></div>' +
      '<div class="chips">' +
        (o.verified ? '<span class="chip2 ok">Verified by you</span>' : '<span class="chip2">Unverified</span>') +
        (o.claimed ? '<span class="chip2 ok">Claimed</span>' : '<span class="chip2">Not claimed</span>') +
        (o.code ? '<span class="chip2">Code: <code>' + esc(o.code) + '</code></span>' : '') +
        (o.expiresAt ? '<span class="chip2">Expires ' + esc(o.expiresAt) + '</span>' : '') +
      '</div>' +
      (o.howTo ? '<p class="offer-how"><b>How to use:</b> ' + esc(o.howTo) + '</p>' : '') +
      '<div class="job-actions">' +
        (o.url ? '<a class="btn btn-outline btn-sm" href="' + esc(o.url) + '" target="_blank" rel="noopener noreferrer">Open offer ↗</a>' : '') +
        '<button class="btn btn-outline btn-sm" type="button" data-action="offer-claimed" data-id="' + o.id + '">' + (o.claimed ? 'Mark not claimed' : 'Mark claimed') + '</button>' +
        '<button class="btn btn-outline btn-sm" type="button" data-action="offer-verified" data-id="' + o.id + '">' + (o.verified ? 'Mark unverified' : 'Mark verified') + '</button>' +
        '<button class="btn btn-outline btn-sm" type="button" data-action="delete-offer" data-id="' + o.id + '">Remove</button>' +
      '</div>' +
    '</article>';
  }
  function renderOffers() {
    var html = '<details class="hcard addbox"><summary>Add an offer, credit or tool you claimed</summary>' +
      '<form id="offerForm"><div class="fgrid">' +
        '<div class="field"><label for="ofTitle">Offer title</label><input id="ofTitle" placeholder="Cloud credits for students"></div>' +
        '<div class="field"><label for="ofProvider">Provider</label><input id="ofProvider" placeholder="CloudCo"></div>' +
        '<div class="field"><label for="ofCategory">Category</label><select id="ofCategory"><option value="tool">Tool</option><option value="cloud">Cloud credits</option><option value="course">Course</option><option value="software">Software</option><option value="event">Event pass</option><option value="other">Other</option></select></div>' +
        '<div class="field"><label for="ofCode">Code (optional)</label><input id="ofCode" placeholder="STUDENT25"></div>' +
        '<div class="field"><label for="ofUrl">Link (optional)</label><input id="ofUrl" placeholder="https://…"></div>' +
        '<div class="field"><label for="ofExpires">Expires on (optional)</label><input id="ofExpires" type="date"></div>' +
        '<div class="field full"><label for="ofHow">How to use it</label><input id="ofHow" placeholder="Redeem from the dashboard, then apply the code at checkout"></div>' +
      '</div><label class="check"><input type="checkbox" id="ofClaimed"> I already claimed it</label>' +
      '<label class="check"><input type="checkbox" id="ofVerified"> I checked this offer myself (verified)</label>' +
      '<div class="job-actions"><button class="btn btn-primary" type="submit">Add offer</button></div></form></details>' +
      '<p class="hint">Offers are ranked by: claimed first, then verified, then expiry. Offers are saved by you; the hub does not scrape coupon sites.</p>';
    var offers = state.data.offers;
    if (!offers.length) return html + emptyState('No offers saved yet.', 'Add a student pack, cloud credit, course coupon or event pass. The list ranks it and shows when it expires.');
    return html + offers.map(offerHtml).join('');
  }

  /* ---------- planner ---------- */
  function todayUTC() {
    var d = new Date();
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  }
  function daysLeft(dateStr) {
    var t = Date.parse(String(dateStr).slice(0, 10) + 'T00:00:00Z');
    if (isNaN(t)) return null;
    return Math.round((t - todayUTC()) / 86400000);
  }
  function focusHtml() {
    var items = [];
    var d = state.data;
    d.todos.forEach(function (t) {
      if (!t.done && t.dueDate) items.push({ when: t.dueDate, title: t.title, kind: 'Task', pri: t.priority });
    });
    d.offers.forEach(function (o) {
      if (o.expiresAt && o.expires !== 'past') items.push({ when: o.expiresAt, title: o.title + (o.claimed ? '' : ' · not claimed'), kind: 'Offer', pri: o.expires === 'soon' ? 'high' : 'normal' });
    });
    if (state.desk && Array.isArray(state.desk.opportunities)) {
      state.desk.opportunities.forEach(function (op) {
        if (op.deadline) items.push({ when: String(op.deadline).slice(0, 10), title: op.title, kind: 'Deadline', pri: 'high' });
      });
    }
    items.sort(function (a, b) { return a.when.localeCompare(b.when); });
    items = items.slice(0, 8);
    var list = items.length ? '<ul class="focus-list">' + items.map(function (item) {
      var left = daysLeft(item.when);
      var when = item.when + (left === null ? '' : left < 0 ? ' (past)' : left === 0 ? ' (today)' : left === 1 ? ' (tomorrow)' : ' (' + left + 'd)');
      return '<li><span class="when' + (left !== null && left < 0 ? ' overdue' : '') + '">' + esc(when) + '</span>' +
        '<span class="kind">' + esc(item.kind) + '</span><span>' + esc(item.title) + '</span>' +
        (item.pri === 'high' ? '<span class="pri pri-high">High</span>' : '') + '</li>';
    }).join('') + '</ul>' : '<p class="hint">Nothing due yet. Add a task or pick a starter plan below.</p>';
    return '<div class="hcard focus"><h3>Next up</h3><p class="meta">Your tasks, expiring offers and desk deadlines in one line, sorted by date.</p>' + list + '</div>';
  }
  function todoHtml(t) {
    return '<li class="todo' + (t.done ? ' done' : '') + '">' +
      '<label class="todo-check"><input type="checkbox" data-action="toggle-todo" data-id="' + t.id + '"' + (t.done ? ' checked' : '') + '><span>' + esc(t.title) + '</span></label>' +
      '<div class="todo-meta"><span class="pri pri-' + t.priority + '">' + t.priority + '</span>' +
      (t.dueDate ? '<span class="meta">Due ' + esc(t.dueDate) + '</span>' : '') +
      '<button class="btn btn-outline btn-sm" type="button" data-action="delete-todo" data-id="' + t.id + '">Delete</button></div>' +
    '</li>';
  }
  function renderPlanner() {
    var plans = state.data.plans.map(function (plan) {
      return '<button class="plan-btn" type="button" data-action="use-plan" data-template="' + esc(plan.id) + '"><b>' + esc(plan.title) + '</b><span>' + esc(plan.blurb) + ' · ' + plan.steps + ' steps</span></button>';
    }).join('');
    var left = '<div class="hcard"><h3 style="margin:0 0 4px;font:700 19px/1.25 var(--sans)">Add a task</h3>' +
      '<form id="todoForm"><div class="fgrid">' +
        '<div class="field full"><label for="tdTitle">Task</label><input id="tdTitle" placeholder="Send resume to Acme HR"></div>' +
        '<div class="field"><label for="tdDue">Due date (optional)</label><input id="tdDue" type="date"></div>' +
        '<div class="field"><label for="tdPriority">Priority</label><select id="tdPriority"><option value="normal">Normal</option><option value="high">High</option><option value="low">Low</option></select></div>' +
      '</div><div class="job-actions"><button class="btn btn-primary" type="submit">Add task</button></div></form>' +
      '<p class="hint" style="margin-top:16px">Starter plans add dated tasks for you:</p><div class="plan-btns">' + plans + '</div></div>';
    var right = '<div class="hcard"><h3 style="margin:0 0 4px;font:700 19px/1.25 var(--sans)">To-do list</h3>' +
      '<p class="meta" style="margin:0 0 8px">' + state.data.todos.filter(function (t) { return !t.done; }).length + ' open · ' + state.data.todos.filter(function (t) { return t.done; }).length + ' done</p>' +
      (state.data.todos.length ? '<ul class="todo-list">' + state.data.todos.map(todoHtml).join('') + '</ul>' : '<p class="hint">No tasks yet.</p>') + '</div>';
    return focusHtml() + '<div class="planner-grid">' + left + right + '</div>';
  }

  /* ---------- profile ---------- */
  function field(label, id, name, value, placeholder) {
    return '<div class="field"><label for="' + id + '">' + esc(label) + '</label><input id="' + id + '" data-field="' + name + '" value="' + esc(value) + '" placeholder="' + esc(placeholder || '') + '"></div>';
  }
  function renderProfile() {
    var p = state.data.profile;
    return '<div class="hcard"><form id="profileForm"><div class="profile-grid">' +
      field('Your name', 'pName', 'name', p.name, 'Asha Sharma') +
      field('Email', 'pEmail', 'email', p.email, 'asha@example.com') +
      field('Phone (optional)', 'pPhone', 'phone', p.phone, '+91 90000 00000') +
      field('Target role', 'pTarget', 'targetRole', p.targetRole, 'Software engineering intern') +
      field('Location / preference', 'pLocation', 'location', p.location, 'Remote, Bengaluru') +
      field('Skills', 'pSkills', 'skills', p.skills, 'Node, TypeScript, SQL, React') +
      field('Links', 'pLinks', 'links', p.links, 'github.com/you · portfolio link') +
      '<div class="field full"><label for="pResume">Resume text (kept on this computer)</label><textarea id="pResume" data-field="resumeText" rows="8" placeholder="Paste your resume text here. It is used only for drafts and saved in local SQLite.">' + esc(p.resumeText) + '</textarea></div>' +
      '</div><div class="job-actions"><button class="btn btn-primary" type="submit">Save profile</button></div>' +
      '<p class="hint">The profile is used for job search defaults and HR email drafts. It stays in local SQLite on this computer and is never uploaded by the hub.</p>' +
      '</form></div>';
  }

  /* ---------- actions ---------- */
  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      return false;
    }
  }
  function setBusy(btn, on, text) {
    if (!btn) return;
    if (on) { btn.dataset.label = btn.textContent; btn.textContent = text || 'Working…'; btn.disabled = true; }
    else { if (btn.dataset.label) btn.textContent = btn.dataset.label; btn.disabled = false; }
  }

  function bindPanel() {
    var panel = $('#hubPanel');

    panel.addEventListener('submit', async function (event) {
      var form = event.target;
      event.preventDefault();
      var btn = $('button[type="submit"]', form);
      try {
        if (form.id === 'jobForm') {
          var q = val('jobQ');
          state.jobsQuery = q;
          state.jobsBusy = true;
          renderPanel();
          try {
            state.jobs = await api('/api/hub/jobs?q=' + encodeURIComponent(q));
          } finally {
            state.jobsBusy = false;
            renderPanel();
          }
          if (state.jobs.hits.length === 0) toast('No roles matched. Try other words or a board link.');
          return;
        }
        if (form.id === 'newsForm') {
          await runNews(val('newsQ'));
          return;
        }
        if (form.id === 'researchForm') {
          var topic = val('researchQ');
          if (!topic) { toast('Add a topic to research.', true); return; }
          state.researchBusy = true;
          renderPanel();
          try {
            await api('/api/hub/research', { method: 'POST', body: { topic: topic } });
            state.researchBusy = false;
            await load();
            toast('Research note saved with sources.');
          } catch (e) {
            state.researchBusy = false;
            renderPanel();
            toast(e.message || 'Research failed.', true);
          }
          return;
        }
        if (form.id === 'appForm') {
          var title = val('apTitle');
          if (!title) { toast('Add a role title.', true); return; }
          setBusy(btn, true, 'Adding…');
          await api('/api/hub/applications', { method: 'POST', body: { action: 'add', title: title, company: val('apCompany'), url: val('apUrl'), contact: val('apContact'), location: val('apLocation'), source: val('apSource') } });
          await load();
          toast('Added to your applications tracker.');
          return;
        }
        if (form.id === 'offerForm') {
          var ofTitle = val('ofTitle');
          if (!ofTitle) { toast('Add an offer title.', true); return; }
          setBusy(btn, true, 'Adding…');
          await api('/api/hub/offers', { method: 'POST', body: { action: 'add', title: ofTitle, provider: val('ofProvider'), category: val('ofCategory'), code: val('ofCode'), url: val('ofUrl'), expiresAt: val('ofExpires'), howTo: val('ofHow'), claimed: $('#ofClaimed').checked, verified: $('#ofVerified').checked } });
          await load();
          toast('Offer saved and ranked.');
          return;
        }
        if (form.id === 'todoForm') {
          var tdTitle = val('tdTitle');
          if (!tdTitle) { toast('Add a task title.', true); return; }
          setBusy(btn, true, 'Adding…');
          await api('/api/hub/todos', { method: 'POST', body: { action: 'add', title: tdTitle, dueDate: val('tdDue'), priority: val('tdPriority') } });
          await load();
          return;
        }
        if (form.id === 'profileForm') {
          var body = {};
          Array.prototype.forEach.call(form.querySelectorAll('[data-field]'), function (el) { body[el.dataset.field] = el.value; });
          setBusy(btn, true, 'Saving…');
          await api('/api/hub/profile', { method: 'POST', body: body });
          await load();
          toast('Profile saved on this computer.');
          return;
        }
      } catch (error) {
        toast(error.message || 'Something went wrong.', true);
        if (btn) setBusy(btn, false);
        if (state.jobsBusy) { state.jobsBusy = false; renderPanel(); }
        if (state.researchBusy) { state.researchBusy = false; renderPanel(); }
      }
    });

    panel.addEventListener('change', async function (event) {
      var el = event.target;
      var action = el.dataset ? el.dataset.action : '';
      if (!action) return;
      try {
        if (action === 'app-status') {
          await api('/api/hub/applications', { method: 'POST', body: { action: 'update', id: el.dataset.id, status: el.value } });
          await load();
          toast('Status saved: ' + (STATUS_LABEL[el.value] || el.value) + '.');
        } else if (action === 'app-contact' || action === 'app-notes') {
          var body = { action: 'update', id: el.dataset.id };
          if (action === 'app-contact') body.contact = el.value; else body.notes = el.value;
          await api('/api/hub/applications', { method: 'POST', body: body });
          await load();
          toast('Saved.');
        } else if (action === 'toggle-todo') {
          await api('/api/hub/todos', { method: 'POST', body: { action: 'toggle', id: el.dataset.id, done: el.checked } });
          await load();
        }
      } catch (error) {
        toast(error.message || 'Could not save.', true);
        await load();
      }
    });

    panel.addEventListener('click', async function (event) {
      var btn = event.target.closest('[data-action]');
      if (!btn || btn.tagName === 'SELECT' || btn.tagName === 'INPUT' || btn.tagName === 'TEXTAREA') return;
      var action = btn.dataset.action;
      var id = btn.dataset.id || '';
      try {
        if (action === 'track-job') {
          var hit = state.jobs && state.jobs.hits[Number(btn.dataset.i)];
          if (!hit) return;
          setBusy(btn, true, 'Adding…');
          await api('/api/hub/applications', { method: 'POST', body: { action: 'add', title: hit.title, company: hit.company, url: hit.url, source: hit.source, location: hit.location } });
          await load();
          toast('Role added to your tracker. Open Applications to draft the HR email.');
          return;
        }
        if (action === 'make-draft') {
          setBusy(btn, true, 'Writing…');
          var res = await api('/api/hub/draft', { method: 'POST', body: { id: id } });
          state.drafts[id] = res.draft;
          renderPanel();
          toast('HR email draft ready. Copy it or open it in Gmail.');
          return;
        }
        if (action === 'copy-draft') {
          var app = state.data.applications.find(function (a) { return a.id === id; });
          var draft = state.drafts[id];
          if (!app || !draft) return;
          var ok = await copyText(draft.subject + '\n\n' + draft.body);
          toast(ok ? 'Draft copied. Paste it in Gmail or WhatsApp.' : 'Copy failed. Select the text and copy it by hand.', !ok);
          return;
        }
        if (action === 'delete-app') {
          await api('/api/hub/applications', { method: 'POST', body: { action: 'delete', id: id } });
          delete state.drafts[id];
          await load();
          toast('Role removed from the tracker.');
          return;
        }
        if (action === 'delete-note') {
          await api('/api/hub/research', { method: 'POST', body: { action: 'delete', id: id } });
          await load();
          toast('Research note removed.');
          return;
        }
        if (action === 'delete-offer') {
          await api('/api/hub/offers', { method: 'POST', body: { action: 'delete', id: id } });
          await load();
          toast('Offer removed.');
          return;
        }
        if (action === 'offer-claimed' || action === 'offer-verified') {
          var offer = state.data.offers.find(function (o) { return o.id === id; });
          if (!offer) return;
          var body = { action: 'update', id: id };
          if (action === 'offer-claimed') body.claimed = !offer.claimed; else body.verified = !offer.verified;
          await api('/api/hub/offers', { method: 'POST', body: body });
          await load();
          return;
        }
        if (action === 'use-plan') {
          setBusy(btn, true, 'Adding tasks…');
          var plan = await api('/api/hub/plan', { method: 'POST', body: { template: btn.dataset.template } });
          await load();
          toast('Added ' + plan.added + ' dated tasks to your planner.');
          return;
        }
        if (action === 'delete-todo') {
          await api('/api/hub/todos', { method: 'POST', body: { action: 'delete', id: id } });
          await load();
          return;
        }
      } catch (error) {
        toast(error.message || 'Something went wrong.', true);
        if (btn && btn.tagName === 'BUTTON') setBusy(btn, false);
      }
    });
  }

  function boot() {
    var initial = new URLSearchParams(location.search).get('tab');
    if (initial && TABS.some(function (t) { return t.id === initial; })) state.tab = initial;
    $('#hubTabs').addEventListener('click', function (event) {
      var tabBtn = event.target.closest('[data-htab]');
      if (!tabBtn) return;
      state.tab = tabBtn.dataset.htab;
      renderTabs();
      renderPanel();
      if (state.tab === 'news' && !state.news && !state.newsBusy) runNews('');
      if (state.tab === 'planner' && !state.desk) refreshDesk();
    });
    bindPanel();
    load().then(function () {
      if (state.tab === 'news' && !state.news && !state.newsBusy) runNews('');
    }).catch(function (error) {
      $('#hubPanel').innerHTML = '<div class="empty"><b>Could not load the hub.</b><p>' + esc(error.message || 'Is the server running?') + '</p></div>';
    });
    refreshDesk();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
