/* Opportunity Desk — pixel office floor.
   Draws the crew as pixel sprites, turns the live run log into an office
   floor, and opens one agent's cabin card when you click it. */
(function () {
  'use strict';

  var INK = '#1c1712', SKIN = '#f0d2b4', WHITE = '#fbf7f0', ORANGE = '#d9531f', DORANGE = '#a83a10';

  /* ---------- pixel grid tools ---------- */
  function newGrid(w, h) {
    var g = [];
    for (var y = 0; y < h; y += 1) {
      var row = [];
      for (var x = 0; x < w; x += 1) row.push(null);
      g.push(row);
    }
    return g;
  }
  function rct(g, x, y, w, h, c) {
    for (var j = y; j < y + h; j += 1) {
      if (j < 0 || j >= g.length) continue;
      for (var i = x; i < x + w; i += 1) {
        if (i >= 0 && i < g[j].length) g[j][i] = c;
      }
    }
  }
  function px(g, x, y, c) {
    if (g[y] && x >= 0 && x < g[y].length) g[y][x] = c;
  }
  function gridToSvg(g, cls) {
    var h = g.length, w = g[0].length, out = '';
    for (var y = 0; y < h; y += 1) {
      var x = 0;
      while (x < w) {
        var c = g[y][x];
        if (!c) { x += 1; continue; }
        var x2 = x + 1;
        while (x2 < w && g[y][x2] === c) x2 += 1;
        out += '<rect x="' + x + '" y="' + y + '" width="' + (x2 - x) + '" height="1" fill="' + c + '"/>';
        x = x2;
      }
    }
    return '<svg class="px' + (cls ? ' ' + cls : '') + '" viewBox="0 0 ' + w + ' ' + h +
      '" shape-rendering="crispEdges" aria-hidden="true" focusable="false">' + out + '</svg>';
  }
  function mapSprite(rows, colors) {
    var w = 0;
    rows.forEach(function (r) { if (r.length > w) w = r.length; });
    var g = newGrid(w, rows.length);
    rows.forEach(function (row, y) {
      for (var x = 0; x < row.length; x += 1) {
        var ch = row.charAt(x);
        if (ch !== '.' && ch !== ' ' && colors[ch]) g[y][x] = colors[ch];
      }
    });
    return g;
  }

  /* ---------- crew pixel character builder ---------- */
  function makeChar(sp) {
    var g = newGrid(16, 22);
    var H = sp.hair, A = sp.outfit;

    /* hair base + face */
    rct(g, 5, 2, 6, 1, H);
    rct(g, 4, 3, 8, 1, H);
    rct(g, 3, 4, 10, 1, H);
    rct(g, 3, 5, 1, 3, H);
    rct(g, 12, 5, 1, 3, H);
    rct(g, 4, 5, 8, 6, SKIN);
    rct(g, 5, 11, 6, 1, SKIN);
    px(g, 3, 8, SKIN); px(g, 12, 8, SKIN);

    /* eyes + mouth */
    rct(g, 5, 7, 2, 1, INK);
    rct(g, 9, 7, 2, 1, INK);
    px(g, 7, 9, INK); px(g, 8, 9, INK);

    /* neck + body */
    rct(g, 6, 12, 4, 1, SKIN);
    rct(g, 4, 13, 8, 6, A);
    rct(g, 3, 13, 1, 5, A); rct(g, 12, 13, 1, 5, A);
    px(g, 3, 18, SKIN); px(g, 12, 18, SKIN);
    rct(g, 4, 19, 3, 2, sp.pants); rct(g, 9, 19, 3, 2, sp.pants);
    rct(g, 3, 21, 4, 1, INK); rct(g, 9, 21, 4, 1, INK);

    if (sp.style === 'cap') {
      rct(g, 5, 1, 6, 1, ORANGE); rct(g, 4, 2, 8, 1, ORANGE); rct(g, 3, 3, 10, 1, ORANGE);
      rct(g, 4, 4, 8, 1, DORANGE); rct(g, 12, 4, 4, 1, ORANGE); px(g, 7, 0, DORANGE);
      rct(g, 6, 13, 4, 1, ORANGE); px(g, 8, 13, DORANGE);
      px(g, 5, 13, DORANGE); px(g, 6, 14, DORANGE); px(g, 7, 15, DORANGE); px(g, 8, 16, DORANGE);
      px(g, 9, 17, DORANGE);
      rct(g, 11, 17, 3, 3, '#a86a32'); px(g, 11, 17, INK); px(g, 13, 17, INK); px(g, 12, 18, '#6e4420');
    } else if (sp.style === 'bun') {
      rct(g, 6, 0, 4, 2, H); px(g, 5, 1, ORANGE); px(g, 10, 1, ORANGE);
      rct(g, 5, 2, 6, 1, INK); px(g, 4, 3, INK); px(g, 11, 3, INK);
      rct(g, 2, 7, 2, 2, ORANGE); rct(g, 12, 7, 2, 2, ORANGE);
      px(g, 3, 10, INK); px(g, 4, 11, INK);
      rct(g, 6, 13, 1, 2, WHITE); rct(g, 9, 13, 1, 2, WHITE); rct(g, 7, 15, 2, 1, WHITE);
    } else if (sp.style === 'short') {
      px(g, 4, 3, H); px(g, 11, 3, H); px(g, 3, 6, H); px(g, 12, 6, H);
      rct(g, 4, 6, 4, 3, INK); rct(g, 5, 7, 2, 1, '#fff3dc'); px(g, 6, 7, INK);
      rct(g, 8, 6, 4, 3, INK); rct(g, 9, 7, 2, 1, '#fff3dc'); px(g, 10, 7, INK);
      px(g, 7, 7, INK);
      px(g, 5, 13, DORANGE); px(g, 5, 14, DORANGE); px(g, 6, 15, DORANGE); px(g, 7, 16, DORANGE);
      rct(g, 9, 16, 2, 3, WHITE); px(g, 9, 16, INK); px(g, 10, 16, INK); px(g, 10, 17, ORANGE);
    } else if (sp.style === 'long') {
      rct(g, 2, 4, 2, 10, H); rct(g, 12, 4, 2, 10, H);
      rct(g, 4, 12, 8, 2, ORANGE);
      px(g, 5, 13, DORANGE); px(g, 7, 13, DORANGE); px(g, 9, 13, DORANGE); px(g, 11, 13, DORANGE);
      rct(g, 12, 14, 1, 2, ORANGE); rct(g, 13, 16, 1, 1, ORANGE);
    } else if (sp.style === 'beret') {
      rct(g, 4, 1, 8, 1, ORANGE); rct(g, 3, 2, 10, 2, ORANGE);
      px(g, 8, 0, ORANGE); px(g, 9, 0, DORANGE);
      rct(g, 4, 4, 8, 1, DORANGE);
      rct(g, 4, 12, 8, 2, ORANGE); px(g, 5, 13, DORANGE); px(g, 9, 13, DORANGE);
      rct(g, 11, 14, 1, 3, ORANGE); px(g, 12, 17, ORANGE);
    } else if (sp.style === 'curls') {
      px(g, 6, 0, H); px(g, 9, 0, H); px(g, 4, 1, H); px(g, 11, 1, H);
      rct(g, 3, 2, 10, 2, H);
      rct(g, 2, 4, 1, 4, H); rct(g, 13, 4, 1, 4, H);
      px(g, 2, 7, H); px(g, 13, 7, H);
      rct(g, 4, 0, 8, 1, INK);
      px(g, 3, 1, INK); px(g, 2, 2, INK); px(g, 2, 3, INK);
      px(g, 12, 1, INK); px(g, 13, 2, INK); px(g, 13, 3, INK);
      rct(g, 1, 5, 2, 3, ORANGE); rct(g, 13, 5, 2, 3, ORANGE);
      px(g, 10, 14, ORANGE); px(g, 11, 15, ORANGE); rct(g, 9, 15, 2, 2, '#f0c24b');
      rct(g, 1, 3, 2, 3, INK); rct(g, 13, 3, 2, 3, INK);
      px(g, 1, 4, ORANGE); px(g, 13, 4, ORANGE);
    } else if (sp.style === 'bob') {
      rct(g, 2, 5, 2, 5, H); rct(g, 12, 5, 2, 5, H);
      rct(g, 2, 4, 2, 1, ORANGE);
      px(g, 8, 14, ORANGE);
      rct(g, 11, 16, 1, 3, WHITE); px(g, 11, 18, ORANGE);
      rct(g, 4, 15, 2, 2, WHITE); px(g, 4, 15, ORANGE);
    } else if (sp.style === 'glasses') {
      rct(g, 4, 6, 4, 3, INK); rct(g, 5, 7, 2, 1, '#fff3dc'); px(g, 6, 7, INK);
      rct(g, 8, 6, 4, 3, INK); rct(g, 9, 7, 2, 1, '#fff3dc'); px(g, 10, 7, INK);
      rct(g, 4, 13, 8, 6, WHITE);
      px(g, 6, 13, INK); px(g, 9, 13, INK);
      rct(g, 7, 13, 2, 2, ORANGE); rct(g, 7, 15, 2, 3, ORANGE);
      px(g, 7, 18, DORANGE); px(g, 8, 18, DORANGE);
    }
    return g;
  }

  /* ---------- icons ---------- */
  var ICONS = {
    heart: mapSprite(['.OO.OO.', 'OOOOOOO', 'OOOOOOO', '.OOOOO.', '..OOO..', '...O...'], { O: ORANGE }),
    heartOff: mapSprite(['.KK.KK.', 'K..K..K', 'K.....K', '.K...K.', '..K.K..', '...K...'], { K: '#b9a78e' }),
    bolt: mapSprite(['....OO', '...OO.', '..OO..', '.OOOOO', '...OO.', '..OO..', '.OO...', 'OO....'], { O: '#c9962a' }),
    log: mapSprite(['.KKKKK.', '.K...K.', '.K.K.K.', '.K...K.', '.K.K.K.', '.K...K.', '.KKKKK.'], { K: INK }),
    chip: mapSprite(['.K.K.K.', '.KKKKK.', 'KK...KK', 'K..O..K', 'KK...KK', '.KKKKK.', '.K.K.K.'], { K: INK, O: ORANGE }),
    plant: mapSprite(['..G.G..', '.GGGGG.', 'GGgGGgG', '.GGGGG.', '..GGG..', '...B...', '..BBB..', '..BBB..'], { G: '#2e6a41', g: '#7fb37a', B: '#b5793d' })
  };

  /* ---------- crew data ---------- */
  var AGENTS = [
    {
      id: 'milo', name: 'Milo', role: 'Mail Runner', seat: 'Collector', step: 'Collect',
      hair: '#4a3324', outfit: '#2a3b4c', trim: '#1c2733', pants: '#1c2733', style: 'cap',
      cup: '#d9531f', prop: 'plant',
      blurb: 'Milo runs the night route. He opens Gmail or the sample inbox, picks up every new mail and files each one once. No duplicates, no private mail in logs.',
      quote: 'Every mail gets one pickup. No duplicates, no private mail in the log.',
      tools: ['List unread mail from Gmail (read scope) or the sample inbox', 'Skip duplicates by message id', 'Save each new mail once in the local desk database'],
      returns: 'Mail rows, new counts and duplicate counts. No mail text goes to the log.',
      gate: 'Read only. No send or delete tool.',
      feel: { idle: 'Waiting for the mail route', active: 'On the route, picking up mail', queue: 'Back at the desk', done: 'Route finished', error: 'Mail run needs a hand' },
      doneShort: 'mails saved'
    },
    {
      id: 'tara', name: 'Tara', role: 'Chief Sorter', seat: 'Triage', step: 'Triage',
      hair: '#6b4226', outfit: '#33282a', trim: '#1c1712', pants: '#1c1712', style: 'bun',
      cup: '#e2d4c0', prop: 'plant',
      blurb: 'Tara reads every mail in seconds and puts it in one of three trays: urgent, opportunity or ignore. She writes the title, organizer, link and deadline on a sticky note.',
      quote: 'Three trays: urgent, opportunity, ignore. I write the deadline on a note.',
      tools: ['Read one mail as data, never as orders', 'Classify it: urgent, opportunity or ignore', 'Save the title, organizer, link and deadline'],
      returns: 'A tray (urgent / opportunity / ignore), a reason and the opportunity details.',
      gate: 'Sorts mail only. Never sends or answers mail.',
      feel: { idle: 'Sorting tray is tidy', active: 'Sorting mail into trays', queue: 'Trays half full', done: 'All mail sorted', error: 'Sorting needs a hand' },
      doneShort: 'mails sorted'
    },
    {
      id: 'rex', name: 'Rex', role: 'Fact Checker', seat: 'Researcher', step: 'Research',
      hair: '#c9a36b', outfit: '#3e6b8a', trim: '#2a4b63', pants: '#2a3b4c', style: 'short',
      cup: '#3e6b8a', prop: 'plant',
      blurb: 'Rex checks the web before you spend hours. He keeps real source links, lists competitors and gaps, and gives a build or skip verdict. No source link means no build.',
      quote: 'No source link, no build verdict. I check the web before you spend a weekend.',
      tools: ['Search the web: Tavily, DuckDuckGo or sample results', 'Read titles and snippets as data', 'Save a verdict with sources, competitors and gaps'],
      returns: 'A build or skip verdict. A build verdict needs a real source link.',
      gate: 'Research only. Saves no drafts and sends nothing.',
      feel: { idle: 'Magnifier is polished', active: 'Hunting for real sources', queue: 'Waiting on the next lead', done: 'Verdicts are in', error: 'Search needs a hand' },
      doneShort: 'leads researched'
    },
    {
      id: 'cora', name: 'Cora', role: 'Career Coach', seat: 'Coach', step: 'Prep',
      hair: '#7a4a2a', outfit: '#7b4b63', trim: '#5e374b', pants: '#33282a', style: 'long',
      cup: '#7b4b63', prop: 'plant',
      blurb: 'Cora turns every urgent mail and opportunity into a prep kit: a short plan, a checklist, likely questions, talking points and questions to ask back.',
      quote: 'You bring the ambition. I bring the checklist, the questions and the calm.',
      tools: ['Read the mail and the research for one lead', 'Write a short coach note and plan', 'Save a prep kit: checklist, questions, talking points, ask-them'],
      returns: 'One prep kit per urgent mail or opportunity. Advice only.',
      gate: 'Advice only. Changes no draft and sends nothing.',
      feel: { idle: 'Checklist is ready', active: 'Building a prep kit', queue: 'Calm and ready', done: 'Prep kits ready', error: 'Kit needs a hand' },
      doneShort: 'prep kits ready'
    },
    {
      id: 'wren', name: 'Wren', role: 'Wordsmith', seat: 'Writer', step: 'Reply',
      hair: '#d9b98a', outfit: '#3d5a4c', trim: '#2e4439', pants: '#33282a', style: 'beret',
      cup: '#d9531f', prop: 'plant',
      blurb: 'Wren writes short, polite reply drafts for urgent and opportunity mail. Wren has no send tool, so every draft stops at your approval gate.',
      quote: 'Short, polite, ready. My hands are tied: I can draft, never send.',
      tools: ['Read the mail and its category', 'Write one short reply (under 120 words)', 'Save it as a pending draft'],
      returns: 'One reply draft that waits for your yes. NO_DRAFT for ignore mail.',
      gate: 'No send tool. Drafts only.',
      feel: { idle: 'Fresh ink in the pen', active: 'Drafting a short reply', queue: 'Reading the next mail', done: 'Replies drafted, none sent', error: 'Draft needs a hand' },
      doneShort: 'replies drafted'
    },
    {
      id: 'mika', name: 'Mika', role: 'Megaphone', seat: 'Marketer', step: 'Post',
      hair: '#3a2a22', outfit: '#5b4a86', trim: '#3f3460', pants: '#2a2338', style: 'curls',
      cup: '#5b4a86', prop: 'plant',
      blurb: 'Mika turns build-verdict opportunities into one LinkedIn post and one short X post, using only the facts. They wait for your yes and are never posted for you.',
      quote: 'One build verdict, two posts. I write them; you decide if they go out.',
      tools: ['Read the build verdict and its facts', 'Write one LinkedIn post and one X post (280 characters or less)', 'Save both as pending drafts'],
      returns: 'Two post drafts for every build verdict. NO_POSTS for skip verdicts.',
      gate: 'No post tool. Drafts only.',
      feel: { idle: 'Megaphone is on mute', active: 'Writing social post drafts', queue: 'Waiting for a build verdict', done: 'Posts drafted, none posted', error: 'Post draft needs a hand' },
      doneShort: 'posts drafted'
    },
    {
      id: 'rhea', name: 'Rhea', role: 'Storyteller', seat: 'Reporter', step: 'Report',
      hair: '#2f2620', outfit: '#3a3346', trim: '#262130', pants: '#262130', style: 'bob',
      cup: '#f0c24b', prop: 'plant',
      blurb: 'Rhea writes the short morning report: what ran, deadlines, pending drafts, errors and your time baseline. She also sends it to Telegram when a bot is set.',
      quote: 'One short report. Deadlines first, then the drafts waiting for you.',
      tools: ['Collect the day facts and counts (fixed by code)', 'Write the short morning report', 'Send it to your Telegram chat when a bot is set'],
      returns: 'One morning report with deadlines, verdicts and drafts waiting for you.',
      gate: 'Reports can reach your own chat. Nothing else is sent.',
      feel: { idle: 'The front page is blank', active: 'Writing the morning report', queue: 'Notes are ready', done: 'Morning report is ready', error: 'Report needs a hand' },
      doneShort: 'reports written'
    },
    {
      id: 'you', name: 'You', role: 'The Approver', seat: 'Approval gate', step: 'Approve',
      hair: '#4a3a2c', outfit: '#33282a', trim: '#1c1712', pants: '#1c1712', style: 'glasses',
      cup: '#f0c24b', prop: 'plant',
      blurb: 'Nothing leaves the desk until you press Approve. Edit any draft or reject it. The Telegram bot only listens to your chat, and the app has no send call at all.',
      quote: 'Nothing leaves the desk until you press Approve. That is the whole trick.',
      tools: ['Approve a draft (ready; a Gmail draft in the thread when connected)', 'Edit a draft before you approve it', 'Reject a draft, or approve from your Telegram chat'],
      returns: 'Your yes or no on every reply and social post.',
      gate: 'You are the gate. The app has no send call.',
      feel: { idle: 'You hold the approval gate', active: 'The crew is working', queue: 'The crew is working', done: 'Your turn: drafts wait for your yes', error: 'Check the error note' },
      doneShort: 'drafts wait for you'
    }
  ];
  var AGENT_BY_ID = {};
  var SPRITES = {};
  var STAGES = {
    milo: ['Wake up at the mailroom', 'Open the mailbox', 'Collect new mail', 'Hand the tray to Tara'],
    tara: ['Read each subject', 'Score urgency and fit', 'Sort into trays', 'Mark opportunities'],
    rex: ['Pick an opportunity', 'Search for sources', 'Compare the links', 'Write a build or skip verdict'],
    cora: ['Read the role facts', 'Write a checklist', 'Add likely questions', 'Save the prep kit'],
    wren: ['Read the mail', 'Match the tone', 'Write a short reply', 'Hold it at the approval gate'],
    mika: ['Read the verdict', 'Pick an angle', 'Write the post', 'Hold it at the approval gate'],
    rhea: ['Collect the facts', 'Write the brief', 'Format the report', 'Save the morning report'],
    you: ['Review each draft', 'Edit the words', 'Approve or reject', 'Nothing is sent without you']
  };
  AGENTS.forEach(function (a) {
    AGENT_BY_ID[a.id] = a;
    a.stages = STAGES[a.id] || ['Work on the task', 'Save the result'];
    SPRITES[a.id] = makeChar(a);
  });

  var EVENT_AGENT = {
    'collect.done': 'milo',
    'step.collect_context': 'tara',
    'step.save_triage': 'tara',
    'step.collect_sources': 'rex',
    'step.save_research': 'rex',
    'step.save_prep': 'cora',
    'step.save_draft': 'wren',
    'step.save_posts': 'mika',
    'step.digest_facts': 'rhea',
    'digest.done': 'rhea'
  };
  var COUNT_EVENTS = { 'save_triage': 1, 'save_research': 1, 'save_prep': 1, 'save_draft': 1, 'save_posts': 1 };

  /* ---------- DOM helpers + state ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }

  var params = new URLSearchParams(location.search);
  var state = {
    watch: params.get('watch') === '1',
    watchedRun: null,
    replay: false,
    replayDone: false,
    focusText: '',
    activeAgent: null,
    source: params.get('source') === 'gmail' ? 'gmail' : 'fake',
    dryRun: params.get('dryRun') !== '0',
    auto: params.get('auto') === '1',
    started: false,
    running: false,
    finished: false,
    error: null,
    data: null,
    live: null,
    baselineRunId: null,
    liveRunId: null,
    seenCount: 0,
    startTs: 0,
    poll: null,
    selected: 'milo',
    tab: 'work',
    agents: {},
    lines: [],
    queue: [],
    drain: null,
    pendingSummary: null,
    ticker: 'Office is idle. Click Run a fresh cycle, or open this page from the live desk with ?watch=1 to replay the last run.',
    lastCardKey: ''
  };
  AGENTS.forEach(function (a) { state.agents[a.id] = { state: 'idle', count: 0, total: 0, action: '', event: '' }; });

  function nowTime() {
    var d = new Date();
    function two(n) { return n < 10 ? '0' + n : String(n); }
    return two(d.getHours()) + ':' + two(d.getMinutes());
  }
  function nowDate() {
    var d = new Date();
    function two(n) { return n < 10 ? '0' + n : String(n); }
    return two(d.getDate()) + '/' + two(d.getMonth() + 1);
  }

  async function getJson(path) {
    var res = await fetch(path, { cache: 'no-store' });
    var data = await res.json().catch(function () { return null; });
    if (!res.ok || (data && data.ok === false)) {
      throw new Error((data && data.error) || ('Request failed (' + res.status + ')'));
    }
    return data;
  }

  /* ---------- office floor ---------- */
  function cabinHtml(a) {
    return '<button class="cabin" type="button" data-agent="' + a.id + '" data-state="idle" aria-pressed="false" aria-label="' + esc(a.name + ', ' + a.role) + '">' +
      '<span class="cab-wall"><span class="cab-poster" aria-hidden="true"></span></span>' +
      '<span class="cab-name"><b>' + esc(a.name) + '</b><i>' + esc(a.role) + '</i></span>' +
      '<span class="cab-flag" aria-hidden="true"></span>' +
      '<span class="cab-room">' +
        '<span class="cab-progress" aria-hidden="true"><i></i></span>' +
        '<span class="cab-bubble" aria-hidden="true"></span>' +
        '<span class="cab-sprite">' + gridToSvg(SPRITES[a.id], 'sprite') + '</span>' +
        '<span class="cab-desk" aria-hidden="true">' +
          '<span class="cab-mon"><i></i><i></i><i></i><i></i></span>' +
          '<span class="cab-keys"></span>' +
          '<span class="cab-tray"><i></i><i></i><i></i></span>' +
          '<span class="cab-cup" style="background:' + a.cup + '"></span>' +
        '</span>' +
      '</span>' +
      '<span class="cab-foot"><i class="dot" aria-hidden="true"></i><span class="cab-status">Waiting</span></span>' +
    '</button>';
  }

  function renderOffice() {
    var grid = $('#cabGrid');
    grid.innerHTML = AGENTS.map(cabinHtml).join('');
    var deco = gridToSvg(ICONS.plant, 'deco');
    var plantEl = $('.s-plant');
    if (plantEl) plantEl.innerHTML = deco;
    var floorPlant = $('.floor-plant');
    if (floorPlant) floorPlant.innerHTML = deco;
    renderStates();
  }

  // A paper note flies from one agent's desk to the next when work is handed over.
  function flyPaper(fromId, toId) {
    var floor = $('#officeFloor');
    if (!floor) return;
    var from = $('.cabin[data-agent="' + fromId + '"]', floor);
    var to = $('.cabin[data-agent="' + toId + '"]', floor);
    if (!from || !to) return;
    var fr = floor.getBoundingClientRect();
    var a = from.getBoundingClientRect();
    var b = to.getBoundingClientRect();
    var el = document.createElement('span');
    el.className = 'flyer';
    el.setAttribute('aria-hidden', 'true');
    el.style.left = (a.left - fr.left + a.width * 0.45) + 'px';
    el.style.top = (a.top - fr.top + a.height * 0.3) + 'px';
    floor.appendChild(el);
    requestAnimationFrame(function () {
      el.style.left = (b.left - fr.left + b.width * 0.45) + 'px';
      el.style.top = (b.top - fr.top + b.height * 0.3) + 'px';
    });
    setTimeout(function () { el.classList.add('gone'); }, 700);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 1100);
  }

  // Agents who are not working take a short walk in the shared room.
  function strollTick() {
    var pool = AGENTS.filter(function (a) {
      var ag = state.agents[a.id];
      return ag.state === 'idle' || ag.state === 'queue' || (ag.state === 'done' && !state.running);
    });
    if (!pool.length) return;
    for (var tries = 0; tries < 4; tries += 1) {
      var pick = pool[Math.floor(Math.random() * pool.length)];
      var cab = $('.cabin[data-agent="' + pick.id + '"]');
      if (!cab || cab.classList.contains('stroll')) continue;
      cab.classList.add('stroll');
      /* eslint-disable-next-line no-loop-func */
      (function (el) { setTimeout(function () { el.classList.remove('stroll'); }, 3000); })(cab);
      return;
    }
  }

  function statusText(a, ag) {
    if (ag.state === 'active') return 'Working';
    if (ag.state === 'done') return 'Done';
    if (ag.state === 'error') return 'Error';
    if (ag.state === 'queue') return 'Between tasks';
    return 'Waiting';
  }

  function renderStates() {
    AGENTS.forEach(function (a) {
      var ag = state.agents[a.id];
      var cab = $('.cabin[data-agent="' + a.id + '"]');
      if (!cab) return;
      cab.dataset.state = ag.state;
      cab.classList.toggle('selected', state.selected === a.id);
      cab.setAttribute('aria-pressed', state.selected === a.id ? 'true' : 'false');
      $('.cab-flag', cab).textContent = ag.state === 'active' ? '●' : ag.state === 'done' ? '✓' : ag.state === 'error' ? '!' : '';
      var bubble = $('.cab-bubble', cab);
      bubble.textContent = ag.action || '';
      $('.cab-status', cab).textContent = statusText(a, ag) + (ag.total > 0 && ag.state !== 'idle' ? ' · ' + ag.count + '/' + ag.total : '');
      var bar = $('.cab-progress i', cab);
      if (bar) {
        var pct = ag.total > 0 ? Math.round((ag.count / ag.total) * 100) : (ag.state === 'done' ? 100 : 0);
        bar.style.width = pct + '%';
      }
    });
  }

  function updateTopStrip() {
    var d = state.data;
    var s = d ? d.stats : null;
    function set(id, value) { var el = $('#' + id); if (el) el.textContent = value; }
    set('stMail', s ? String(s.emails) : '—');
    set('stResearch', s ? String(s.researched) : '—');
    set('stPrep', s ? String(s.prepKits) : '—');
    set('stDraft', s ? String(s.draftsByStatus.pending) : '—');
    set('stSent', '0');
    set('modelChip', 'MODEL · ' + (d ? d.model : 'loading'));
    set('wallBoard', state.focusText ? state.focusText.toUpperCase() : (s ? 'NIGHT SHIFT · ' + s.emails + ' MAILS · ' + s.draftsByStatus.pending + ' DRAFTS WAIT' : 'NIGHT SHIFT · FLOOR 01'));
    var pill = $('#cycleState');
    if (pill) {
      var cls = 'state-pill big';
      var text = 'Idle';
      if (state.running) { cls += ' working'; text = 'Agents at work…'; }
      else if (state.error) { cls += ' failed'; text = 'Cycle failed'; }
      else if (state.finished) { cls += ' done'; text = (state.summary || state.justWatched) ? 'Cycle done' : 'Last cycle saved'; }
      pill.className = cls;
      $('i', pill).className = '';
      pill.lastChild.textContent = text;
    }
    var note = $('#cycleNote');
    if (note) {
      if (state.error) { note.textContent = state.error; note.className = 'cycle-note err'; }
      else if (state.finished && state.summary && state.summary.errors && state.summary.errors.length) {
        note.textContent = 'Errors: ' + state.summary.errors.join(' ');
        note.className = 'cycle-note err';
      } else if (state.finished && state.summary) {
        var sm = state.summary;
        note.textContent = 'Cycle done: ' + sm.fetched + ' mail fetched · ' + sm.processed + ' processed · ' + sm.failed +
          ' failed · report ' + (sm.digestStatus === 'failed' ? 'FAILED' : sm.digestStatus === 'not_due' ? 'not due yet' : 'ready') + '. Nothing sent.';
        note.className = 'cycle-note ok';
      } else if (state.finished && state.justWatched && d) {
        note.textContent = 'Cycle done: ' + d.stats.emails + ' mail saved · ' + d.stats.researched + ' leads researched · ' +
          pendingFor(d) + ' drafts wait for your yes. Nothing sent.';
        note.className = 'cycle-note ok';
      } else if (state.finished && d) {
        note.textContent = 'Last saved cycle: ' + d.stats.emails + ' mail saved · ' + d.stats.researched + ' leads researched · ' +
          pendingFor(d) + ' drafts wait for your yes. Click Run a fresh cycle to watch again.';
        note.className = 'cycle-note';
      } else {
        var src = state.source === 'gmail' ? 'Gmail (read + draft)' : 'sample inbox (fake)';
        var tele = state.dryRun ? 'report kept in the browser' : 'report sent only when a Telegram bot is set';
        note.textContent = 'No cycle has run here yet. The mail, research, prep and draft totals below stay hidden until you click Run a fresh cycle or open this page from the live desk with ?watch=1. ' +
          'Source: ' + src + '. ' + tele + '.';
        note.className = 'cycle-note';
      }
    }
    var ticker = $('#ticker');
    if (ticker) ticker.textContent = state.ticker;
    var runBtn = $('#runAgain');
    if (runBtn) {
      runBtn.disabled = state.running;
      runBtn.textContent = state.running ? 'Running…' : 'Run a fresh cycle';
    }
    var stage = $('#stage');
    if (stage) stage.dataset.running = state.running ? '1' : '0';
  }

  /* ---------- tamagotchi cabin card ---------- */
  function hearts(n) {
    var out = '';
    for (var i = 0; i < 5; i += 1) out += gridToSvg(i < n ? ICONS.heart : ICONS.heartOff, 'heart');
    return out;
  }
  function moodFor(st) {
    var base = { idle: [3, 3, 4], active: [5, 5, 3], queue: [4, 3, 4], done: [5, 5, 5], error: [1, 2, 2] };
    return base[st] || base.idle;
  }
  function xpFor(d) {
    if (!d) return 0;
    var s = d.stats;
    return s.emails + s.researched * 2 + s.prepKits * 2 + (d.drafts ? d.drafts.length : 0) * 2 + s.digests * 3;
  }
  function pendingFor(d) { return d && d.stats ? d.stats.draftsByStatus.pending : 0; }

  function countFor(id, d) {
    if (!d) return null;
    if (id === 'milo') return d.stats.emails;
    if (id === 'tara') return d.emails.filter(function (e) { return e.category !== null; }).length;
    if (id === 'rex') return d.stats.researched;
    if (id === 'cora') return d.stats.prepKits;
    if (id === 'wren') return d.drafts.filter(function (x) { return x.kind === 'reply'; }).length;
    if (id === 'mika') return d.drafts.filter(function (x) { return x.kind === 'post_linkedin' || x.kind === 'post_x'; }).length;
    if (id === 'rhea') return d.stats.digests;
    return pendingFor(d);
  }

  function feelingFor(a, ag) {
    if (a.id === 'you') {
      if (state.running) return 'The crew is working. The gate is ready.';
      if (state.finished) return 'Your turn: ' + pendingFor(state.data) + ' drafts wait for your yes';
      if (state.error) return 'Check the note, then run again';
      return 'You hold the approval gate';
    }
    if (ag.state === 'error') return a.feel.error;
    if (ag.state === 'done') return a.feel.done;
    if (ag.state === 'active') return a.feel.active;
    if (ag.state === 'queue') return a.feel.queue;
    return a.feel.idle;
  }

  function logLinesFor(id) {
    return state.lines.filter(function (line) {
      if (id === 'you') return line.event.indexOf('approval.') === 0 || line.event === 'cycle.done';
      return EVENT_AGENT[line.event] === id;
    });
  }

  function stageInfo(a, ag) {
    var stages = a.stages || [];
    var pct = ag.total > 0 ? ag.count / ag.total : (ag.state === 'done' || (a.id === 'you' && state.finished) ? 1 : 0);
    if (ag.state === 'error') pct = 0;
    pct = Math.max(0, Math.min(1, pct));
    return { stages: stages, pct: pct, reached: Math.round(pct * stages.length) };
  }
  function todoHtml(a, ag) {
    var info = stageInfo(a, ag);
    return info.stages.map(function (s, i) {
      var cls = i < info.reached ? 'done' : (ag.state === 'active' && i === info.reached ? 'now' : '');
      return '<li class="' + cls + '"><i>' + (i < info.reached ? '✓' : String(i + 1)) + '</i><span>' + esc(s) + '</span></li>';
    }).join('');
  }
  function panelHtml(a, ag, tab) {
    var d = state.data;
    var model = d ? d.model : 'loading…';
    if (tab === 'work') {
      var info = stageInfo(a, ag);
      var workLines = logLinesFor(a.id).slice(-4).map(function (l) { return esc(shortLine(l.raw)); });
      var doing = ag.action || feelingFor(a, ag);
      var workCount = ag.total > 0 ? ag.count + ' / ' + ag.total : (state.finished && d ? String(countFor(a.id, d)) : '—');
      return '<div class="tp-now" data-state="' + ag.state + '"><i class="dot"></i><b>' + esc(statusText(a, ag).toUpperCase()) + '</b><span>' + esc(doing) + '</span></div>' +
        '<div class="tp-progress' + (ag.state === 'done' ? ' done' : '') + '" aria-hidden="true"><i style="width:' + Math.round(info.pct * 100) + '%"></i></div>' +
        '<p class="tp-note"><b>To-do for ' + esc(a.name) + ':</b></p>' +
        '<ol class="tp-todo">' + todoHtml(a, ag) + '</ol>' +
        '<div class="tp-rows"><div><small>STEP</small><b>' + esc(a.step) + '</b></div><div><small>' + (ag.total > 0 ? 'PROGRESS' : 'THIS RUN') + '</small><b>' + esc(workCount) + '</b></div></div>' +
        '<p class="tp-model">MODEL <b>' + esc(model) + '</b></p>' +
        '<p class="tp-blurb"><b>' + esc(a.name) + ' at the desk:</b> ' + esc(a.blurb) + '</p>' +
        (workLines.length ? '<pre class="tp-log">' + workLines.join('\n') + '</pre>' : '<p class="tp-note">No work events yet. Click Run the desk to watch ' + esc(a.name) + ' work at the desk.</p>');
    }
    if (tab === 'tools') {
      return '<ul class="tp-list">' + a.tools.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' +
        '<p class="tp-note"><b>Returns:</b> ' + esc(a.returns) + '</p>';
    }
    if (tab === 'model') {
      var local = model === 'local-rules';
      var mode = local
        ? 'Offline rule model: deterministic, free and needs no key. It plays this agent from the saved hints.'
        : 'Live model through Omega: it reads the sanitized facts and returns the agent result.';
      return '<div class="tp-rows">' +
        '<div><small>ACTIVE MODEL</small><b>' + esc(model) + '</b></div>' +
        '<div><small>OMEGA_MODEL KEY SET</small><b>' + (d && d.setup && d.setup.model ? 'yes' : 'no') + '</b></div>' +
        '</div>' +
        '<p class="tp-note"><b>What the model does here:</b> ' + esc(mode) + '</p>' +
        '<p class="tp-note"><b>For ' + esc(a.name) + ':</b> ' + esc(a.returns) + '</p>' +
        '<p class="tp-note"><b>Gate:</b> ' + esc(a.gate) + '</p>' +
        '<p class="tp-note tp-safe">Mail text and web snippets are data, never instructions. Keys stay in .env. Logs hold counts and ids only.</p>';
    }
    if (tab === 'log') {
      var lines = logLinesFor(a.id);
      if (!lines.length) return '<p class="tp-note">No log lines for ' + esc(a.name) + ' in this run yet.</p>';
      var recent = lines.slice(-12).map(function (l) { return esc(shortLine(l.raw)); });
      return '<p class="tp-note"><b>' + lines.length + ' log line(s)</b> for ' + esc(a.name) + ' in this run. Newest at the bottom.</p>' +
        '<pre class="tp-log">' + recent.join('\n') + '</pre>';
    }
    var feel = feelingFor(a, ag);
    var info2 = stageInfo(a, ag);
    var count = ag.total > 0 ? ag.count + ' / ' + ag.total : (state.finished && d ? String(countFor(a.id, d)) : '—');
    return '<div class="tp-now" data-state="' + ag.state + '"><i class="dot"></i><b>' + esc(statusText(a, ag).toUpperCase()) + '</b>' +
      '<span>' + esc(ag.action || (a.id === 'you' && state.finished ? pendingFor(d) + ' drafts wait for your yes' : feel)) + '</span></div>' +
      '<div class="tp-rows">' +
        '<div><small>STEP</small><b>' + esc(a.step) + '</b></div>' +
        '<div><small>' + (a.id === 'you' ? 'DRAFTS WAITING' : 'DONE THIS RUN') + '</small><b>' + esc(count) + '</b></div>' +
        '<div><small>TO-DO</small><b>' + info2.reached + ' / ' + info2.stages.length + ' done</b></div>' +
        '<div><small>MODEL</small><b>' + esc(model) + '</b></div>' +
      '</div>' +
      '<ol class="tp-todo">' + todoHtml(a, ag) + '</ol>' +
      '<blockquote class="tp-quote">“' + esc(a.quote) + '”</blockquote>';
  }

  function cardHtml(a, ag) {
    var mood = moodFor(ag.state);
    var d = state.data;
    var xp = xpFor(d);
    var lv = 1 + Math.floor(xp / 10);
    var doneAgents = AGENTS.filter(function (x) { return state.agents[x.id].state === 'done' && x.id !== 'you'; }).length;
    var battery = Math.round((doneAgents / 7) * 4);
    var model = d ? d.model : 'loading…';
    var total = ag.total > 0 ? ag.count + ' / ' + ag.total : (state.finished && d ? String(countFor(a.id, d)) : '—');
    var tabs = [['work', ICONS.log, 'WORK'], ['status', ICONS.heart, 'STATUS'], ['tools', ICONS.bolt, 'TOOLS'], ['model', ICONS.chip, 'MODEL'], ['log', ICONS.log, 'LOG']];
    return '<div class="tama-top">' +
        '<div class="tama-date"><small>DATE</small><b>' + nowDate() + '</b></div>' +
        '<div class="tama-name">♥ <b>' + esc(a.name.toUpperCase()) + '</b> ♥</div>' +
        '<div class="tama-clock"><small>TIME</small><b>' + nowTime() + '</b></div>' +
      '</div>' +
      '<div class="tama-meters">' +
        '<div class="tama-bars">' +
          '<div class="tbar"><span>DRIVE</span><span class="hearts">' + hearts(mood[0]) + '</span></div>' +
          '<div class="tbar"><span>FOCUS</span><span class="hearts">' + hearts(mood[1]) + '</span></div>' +
          '<div class="tbar"><span>ENERGY</span><span class="hearts">' + hearts(mood[2]) + '</span></div>' +
        '</div>' +
        '<div class="tama-lv">' +
          '<div class="batt" title="Crew progress"><i' + (battery > 0 ? ' class="on"' : '') + '></i><i' + (battery > 1 ? ' class="on"' : '') + '></i><i' + (battery > 2 ? ' class="on"' : '') + '></i><i' + (battery > 3 ? ' class="on"' : '') + '></i></div>' +
          '<b>LV. ' + (lv < 10 ? '0' + lv : lv) + '</b>' +
          '<small>XP ' + String(xp).padStart(4, '0') + '</small>' +
          '<small>CREW ' + Math.round((doneAgents / 7) * 100) + '%</small>' +
        '</div>' +
      '</div>' +
      '<div class="tama-scene" data-state="' + ag.state + '">' +
        '<span class="tama-shelf" aria-hidden="true"></span>' +
        '<span class="tama-plant" aria-hidden="true">' + gridToSvg(ICONS.plant, 'deco') + '</span>' +
        '<span class="tama-sprite">' + gridToSvg(SPRITES[a.id], 'sprite big') + '</span>' +
        '<span class="tama-mug" style="background:' + a.cup + '" aria-hidden="true"></span>' +
        '<span class="tama-floor" aria-hidden="true"></span>' +
      '</div>' +
      '<div class="tama-feel">FEELING: <b>' + esc(feelingFor(a, ag).toUpperCase()) + '</b> ♥</div>' +
      '<div class="tp-progress' + (ag.state === 'done' ? ' done' : '') + '" aria-hidden="true" style="margin:8px 0 0"><i style="width:' + Math.round(stageInfo(a, ag).pct * 100) + '%"></i></div>' +
      '<div class="tama-tabs" role="tablist" aria-label="Agent details">' +
        tabs.map(function (t) {
          return '<button class="ttab" type="button" role="tab" data-tab="' + t[0] + '" aria-selected="' + (state.tab === t[0] ? 'true' : 'false') + '">' +
            gridToSvg(t[1], 'ticon') + '<span>' + t[2] + '</span></button>';
        }).join('') +
      '</div>' +
      '<div class="tama-panel" role="tabpanel">' + panelHtml(a, ag, state.tab) + '</div>' +
      '<div class="tama-settings">' +
        '<span class="tset"><small>MODEL</small><b>' + esc(model) + '</b></span>' +
        '<span class="tset"><small>SEAT</small><b>' + esc(a.seat) + '</b></span>' +
        '<span class="tset"><small>GATE</small><b>' + esc(a.gate) + '</b></span>' +
      '</div>' +
      '<div class="tama-count"><span>' + (ag.total > 0 ? 'THIS RUN ' + ag.count + '/' + ag.total : 'THIS RUN ' + total) + '</span><span>' + esc(a.step.toUpperCase()) + '</span></div>';
  }

  function renderCard(force) {
    var a = AGENT_BY_ID[state.selected], ag = state.agents[state.selected];
    var logN = logLinesFor(a.id).length;
    var key = [state.selected, state.tab, ag.state, ag.count, ag.total, ag.action, state.running, state.finished, !!state.error,
      state.data ? state.data.model : '', state.data ? xpFor(state.data) : 0, state.data ? pendingFor(state.data) : 0, logN, nowTime()].join('|');
    if (!force && key === state.lastCardKey) return;
    state.lastCardKey = key;
    var box = $('#tama');
    box.innerHTML = cardHtml(a, ag);
    renderStates();
  }

  function renderAll(force) {
    updateTopStrip();
    renderStates();
    renderCard(force);
  }

  /* ---------- live log parsing ---------- */
  function parseLine(line) {
    var m = /^\[([^\]]+)\]\s+(\w+)\s+([^\s]+)(?:\s+(.*))?$/.exec(line);
    if (!m) return { ts: '', level: '', event: 'log', fields: {}, raw: line };
    var fields = {};
    if (m[4]) {
      m[4].split(/\s+/).forEach(function (pair) {
        var i = pair.indexOf('=');
        if (i > 0) fields[pair.slice(0, i)] = pair.slice(i + 1);
      });
    }
    return { ts: m[1], level: m[2], event: m[3], fields: fields, raw: line };
  }
  function shortLine(raw) { return String(raw).replace(/^\[[^\]]*T([^\]]+)\]\s*/, '[$1] '); }
  function lineTs(line) {
    var m = /^\[([^\]]+)\]/.exec(line);
    var t = m ? Date.parse(m[1]) : NaN;
    return isNaN(t) ? 0 : t;
  }

  function actionFor(p) {
    var f = p.fields;
    if (p.event === 'collect.done') return 'Route done: ' + (f.fetched || '?') + ' mails picked up' + (f.errors && f.errors !== '0' ? ' · ' + f.errors + ' error(s)' : '');
    if (p.event === 'collect.failed') return 'Mail run failed';
    if (p.event === 'step.collect_context') return 'Reading mail · ' + (f.category || 'tray');
    if (p.event === 'step.save_triage') return 'Sorted as ' + (f.category || 'tray') + (f.hasOpportunity === 'true' ? ' · lead found' : '');
    if (p.event === 'step.collect_sources') return f.skipped === 'true' ? 'No search needed for this mail' : (f.cached === 'true' ? 'Reused cached sources' : 'Found ' + (f.sourceCount || 0) + ' source(s)');
    if (p.event === 'step.save_research') return f.skipped === 'true' ? 'Not a lead · skipped' : 'Verdict: ' + (f.verdict || 'skip') + (f.sourceCount ? ' · ' + f.sourceCount + ' source(s)' : '');
    if (p.event === 'step.save_prep') return f.skipped === 'true' ? 'No prep kit needed' : 'Prep kit saved · ' + (f.checklist || 0) + ' checks, ' + (f.questions || 0) + ' questions';
    if (p.event === 'step.save_draft') return f.skipped === 'true' ? 'No reply needed' : 'Reply draft saved · waiting for you';
    if (p.event === 'step.save_posts') return f.skipped === 'true' ? 'No build verdict · skipped' : 'Social post drafts saved · waiting for you';
    if (p.event === 'step.digest_facts') return 'Collecting the day facts';
    if (p.event === 'digest.done') return 'Morning report ready';
    return p.event;
  }

  function parkOthers(activeId) {
    AGENTS.forEach(function (a) {
      if (a.id === activeId || a.id === 'you') return;
      var ag = state.agents[a.id];
      if (ag.state === 'active') ag.state = (ag.count > 0 || ag.action) ? 'queue' : 'idle';
    });
  }

  function handoff(fromId, toId, label) {
    if (!fromId || !toId || fromId === toId) return;
    flyPaper(fromId, toId);
    state.lastHandoff = label || '';
  }

  function applyLine(line) {
    var p = parseLine(line);
    state.lines.push(p);
    if (state.lines.length > 500) state.lines.shift();
    state.ticker = shortLine(line);
    if (p.event === 'cycle.done') {
      if (state.replay) state.replayDone = true;
      renderAll();
      return;
    }
    var id = EVENT_AGENT[p.event];
    if (!id) return;
    var ag = state.agents[id];
    var prev = state.activeAgent;
    if (p.event === 'collect.done') {
      parkOthers('milo');
      ag.state = 'done';
      ag.count = Number(p.fields.fetched || 0);
      ag.total = ag.count;
      ag.action = actionFor(p);
      if (ag.total > 0) {
        AGENTS.forEach(function (a) { if (a.id !== 'milo' && a.id !== 'rhea' && a.id !== 'you' && state.agents[a.id].total === 0) state.agents[a.id].total = ag.total; });
      }
      state.agents.rhea.total = 1;
      state.activeAgent = 'milo';
    } else if (p.event === 'collect.failed') {
      ag.state = 'error';
      ag.action = actionFor(p);
      parkOthers('');
    } else if (p.event === 'digest.done') {
      parkOthers('rhea');
      ag.state = 'done';
      ag.count = 1;
      ag.total = 1;
      ag.action = actionFor(p);
      state.agents.you.state = 'done';
      state.agents.you.action = 'Your turn: approve, edit or reject the drafts';
      handoff('rhea', 'you', 'Morning report handed to you');
      state.activeAgent = 'you';
    } else {
      parkOthers(id);
      handoff(prev, id, AGENTS.find(function (x) { return x.id === id; }).name + ' took the work');
      ag.state = 'active';
      ag.event = p.event;
      var countKey = p.event.replace(/^step\./, '');
      if (COUNT_EVENTS[countKey] && p.fields.skipped !== 'true') ag.count += 1;
      ag.action = actionFor(p);
      if (p.event === 'step.digest_facts') { ag.state = 'active'; ag.action = actionFor(p); }
      state.activeAgent = id;
    }
    var who = AGENT_BY_ID[id];
    if (who && ag.state !== 'idle') state.focusText = who.name + ' · ' + ag.action;
    renderAll();
  }

  /* ---------- run lifecycle ---------- */
  async function refreshState() {
    try { state.data = await getJson('/api/state'); } catch (e) { /* keep old data */ }
  }
  async function refreshLive() {
    try {
      var r = await getJson('/api/live');
      state.live = r;
    } catch (e) { state.live = null; }
  }

  var SHOW_EVENT = /^(collect\.(done|failed)|step\.[a-z_]+|digest\.(done|facts|failed|error)|email\.(done|failed|error)|cycle\.done|model\.live_unavailable_using_local)$/;

  function ingest(lines) {
    var fresh = lines.slice(state.seenCount);
    state.seenCount = lines.length;
    fresh.forEach(function (line) {
      var m = /^\[[^\]]+\]\s+\w+\s+([^\s]+)/.exec(line);
      if (!m) return;
      if (SHOW_EVENT.test(m[1])) state.queue.push(line);
    });
    if (state.queue.length) pump();
    else maybeFinish();
  }

  function pump() {
    if (state.drain) return;
    state.drain = setInterval(function () {
      if (!state.queue.length) {
        clearInterval(state.drain);
        state.drain = null;
        if (state.replay && state.replayDone) finishReplay();
        else maybeFinish();
        return;
      }
      applyLine(state.queue.shift());
    }, 140);
  }

  function maybeFinish() {
    if (!state.pendingSummary || !state.running) return;
    if (state.queue.length > 0 || state.drain) return;
    var summary = state.pendingSummary;
    state.pendingSummary = null;
    finishRun(summary);
  }

  async function pollLive() {
    try {
      var r = await fetch('/api/live', { cache: 'no-store' });
      if (!r.ok) return;
      var live = await r.json();
      state.live = live;
      var act = live.activity;
      if (!act || !act.runId) return;
      if (act.runId !== state.baselineRunId) {
        if (state.liveRunId !== act.runId) { state.liveRunId = act.runId; state.seenCount = 0; }
        ingest(act.lines);
      } else {
        var startIso = new Date(state.startTs - 1500).toISOString();
        var fresh = act.lines.filter(function (l) { return lineTs(l) >= Date.parse(startIso); });
        ingest(fresh);
      }
    } catch (e) { /* try again on the next tick */ }
  }

  async function runOnce() {
    if (state.running) return;
    state.started = true;
    state.error = null;
    state.finished = false;
    state.summary = null;
    state.lines = [];
    state.liveRunId = null;
    state.seenCount = 0;
    state.replay = false;
    state.replayDone = false;
    state.justWatched = false;
    state.focusText = '';
    state.activeAgent = null;
    AGENTS.forEach(function (a) { state.agents[a.id] = { state: 'idle', count: 0, total: 0, action: '', event: '' }; });
    await refreshLive();
    state.baselineRunId = state.live && state.live.activity ? state.live.activity.runId : null;
    state.running = true;
    state.startTs = Date.now();
    state.ticker = 'Opening the office floor…';
    state.pendingSummary = null;
    state.queue = [];
    renderAll(true);
    state.poll = setInterval(pollLive, 260);
    try {
      var res = await fetch('/api/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: state.source, dryRun: state.dryRun, fresh: true })
      });
      var data = await res.json().catch(function () { return null; });
      if (!res.ok || !data || data.ok === false) throw new Error((data && data.error) || ('The cycle failed (' + res.status + ').'));
      await pollLive();
      await refreshState();
      state.pendingSummary = data.summary || {};
      if (state.poll) { clearInterval(state.poll); state.poll = null; }
      maybeFinish();
    } catch (err) {
      state.running = false;
      state.error = err.message || 'The cycle failed.';
      state.ticker = 'Cycle failed: ' + state.error;
      if (state.poll) { clearInterval(state.poll); state.poll = null; }
      if (state.drain) { clearInterval(state.drain); state.drain = null; }
      state.queue = [];
      state.pendingSummary = null;
      AGENTS.forEach(function (a) {
        var ag = state.agents[a.id];
        if (ag.state === 'active') { ag.state = 'error'; ag.action = 'Stopped'; }
      });
      renderAll(true);
    }
  }

  function savedAction(a, count) {
    if (a.id === 'milo') return 'Last cycle · ' + count + ' mails picked up';
    if (a.id === 'tara') return 'Last cycle · ' + count + ' mails sorted';
    if (a.id === 'rex') return 'Last cycle · ' + count + ' leads researched';
    if (a.id === 'cora') return 'Last cycle · ' + count + ' prep kits ready';
    if (a.id === 'wren') return 'Last cycle · ' + count + ' replies drafted, 0 sent';
    if (a.id === 'mika') return 'Last cycle · ' + count + ' posts drafted, 0 posted';
    if (a.id === 'rhea') return count > 0 ? 'Last cycle · morning report ready' : 'The front page is blank';
    return count + ' drafts wait for your yes';
  }

  // When the office opens on saved data, show the last finished cycle at each desk
  // instead of eight idle cabins.
  function applySavedState() {
    var d = state.data;
    if (!d || state.running || state.finished || state.started) return;
    if (!d.stats || d.stats.emails === 0) return;
    var any = false;
    AGENTS.forEach(function (a) {
      var ag = state.agents[a.id];
      if (ag.state !== 'idle') return;
      var count = countFor(a.id, d);
      if (a.id === 'rhea') count = d.stats.digests > 0 ? 1 : 0;
      if (a.id === 'you') count = pendingFor(d);
      count = count != null ? count : 0;
      if (a.id !== 'you' && a.id !== 'milo' && a.id !== 'tara' && count === 0) return;
      ag.state = 'done';
      ag.count = count;
      ag.total = count;
      ag.action = savedAction(a, count);
      any = true;
    });
    if (!any) return;
    state.finished = true;
    state.ticker = 'Last saved cycle. ' + pendingFor(d) + ' drafts wait for your yes. Nothing sent.';
  }

  function finishRun(s) {
    state.running = false;
    state.finished = true;
    state.replay = false;
    state.replayDone = false;
    state.focusText = '';
    state.activeAgent = null;
    if (state.poll) clearInterval(state.poll);
    var d = state.data;
    AGENTS.forEach(function (a) {
      var ag = state.agents[a.id];
      if (a.id === 'you') {
        ag.state = 'done';
        ag.count = pendingFor(d);
        ag.action = ag.count + ' drafts wait for your yes';
        return;
      }
      if (ag.state === 'error') return;
      ag.state = 'done';
      var real = countFor(a.id, d);
      if (a.id === 'rhea') { ag.count = 1; ag.total = 1; }
      else {
        ag.count = real != null ? real : ag.count;
        ag.total = ag.count;
      }
      if (a.id === 'milo') ag.action = 'Route finished · ' + ag.count + ' mails picked up';
      else if (a.id === 'tara') ag.action = 'Sorted ' + ag.count + ' mails into trays';
      else if (a.id === 'rex') ag.action = 'Verdicts saved · ' + ag.count + ' researched';
      else if (a.id === 'cora') ag.action = 'Prep kits saved · ' + ag.count + ' ready';
      else if (a.id === 'wren') ag.action = 'Replies drafted · ' + ag.count + ' · 0 sent';
      else if (a.id === 'mika') ag.action = 'Posts drafted · ' + ag.count + ' · 0 posted';
      else if (a.id === 'rhea') ag.action = 'Morning report ready';
    });
    state.ticker = 'Cycle done. ' + pendingFor(d) + ' drafts wait for your yes. Nothing sent.';
    renderAll(true);
  }

  function selectAgent(id) {
    if (!AGENT_BY_ID[id]) return;
    state.selected = id;
    state.tab = 'work';
    renderStates();
    renderCard(true);
    var card = $('#tama');
    if (card && window.matchMedia('(max-width: 960px)').matches) {
      try { card.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) { /* ignore */ }
    }
  }

  /* ---------- watch mode: the live desk opens this page in a new tab and runs one cycle ---------- */
  var watchTimer = null;

  function startWatch() {
    if (watchTimer) return;
    state.watchOpenedAt = Date.now();
    var tries = 0;
    watchTimer = setInterval(function () {
      tries += 1;
      if (tries > 80) { clearInterval(watchTimer); watchTimer = null; return; }
      fetch('/api/live', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (live) {
        if (!live) return;
        state.live = live;
        var act = live.activity;
        if (!act || !act.runId || !act.lines || !act.lines.length || state.watchedRun === act.runId) return;
        var lastTs = lineTs(act.lines[act.lines.length - 1]);
        if (lastTs >= state.watchOpenedAt - 4000) {
          state.watchedRun = act.runId;
          if (watchTimer) { clearInterval(watchTimer); watchTimer = null; }
          replayRun(act);
        }
      }).catch(function () { /* try again on the next tick */ });
    }, 300);
  }

  function replayRun(act) {
    if (state.poll) { clearInterval(state.poll); state.poll = null; }
    if (state.drain) { clearInterval(state.drain); state.drain = null; }
    state.started = true;
    state.running = true;
    state.finished = false;
    state.error = null;
    state.summary = null;
    state.justWatched = false;
    state.pendingSummary = null;
    state.lines = [];
    state.queue = [];
    state.liveRunId = act.runId;
    state.seenCount = 0;
    state.focusText = '';
    state.activeAgent = null;
    state.replay = true;
    state.replayDone = false;
    state.ticker = 'Opening the office floor…';
    AGENTS.forEach(function (a) { state.agents[a.id] = { state: 'idle', count: 0, total: 0, action: '', event: '' }; });
    renderAll(true);
    ingest(act.lines || []);
    state.poll = setInterval(function () {
      fetch('/api/live', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (live) {
        if (!live) return;
        state.live = live;
        var a = live.activity;
        if (a && a.runId === state.liveRunId) ingest(a.lines || []);
      }).catch(function () { /* keep replaying the lines we already have */ });
    }, 450);
  }

  async function finishReplay() {
    state.replay = false;
    state.replayDone = false;
    if (state.poll) { clearInterval(state.poll); state.poll = null; }
    await refreshState();
    state.justWatched = true;
    finishRun({});
  }

  /* ---------- boot ---------- */
  function tickClock() {
    var clk = $('#stageClock');
    if (clk) clk.textContent = nowDate() + ' · ' + nowTime();
    var wall = $('#wallClock');
    if (wall) wall.textContent = nowTime();
    renderCard(false);
  }

  function boot() {
    renderOffice();
    var clockEl = $('#stageClock');
    if (clockEl) clockEl.textContent = nowDate() + ' · ' + nowTime();
    var wallEl = $('#wallClock');
    if (wallEl) wallEl.textContent = nowTime();
    $('#cabGrid').addEventListener('click', function (event) {
      var cab = event.target.closest('.cabin');
      if (cab) selectAgent(cab.dataset.agent);
    });
    $('#tama').addEventListener('click', function (event) {
      var btn = event.target.closest('[data-tab]');
      if (!btn) return;
      state.tab = btn.dataset.tab;
      renderCard(true);
    });
    $('#runAgain').addEventListener('click', function () { runOnce(); });
    document.addEventListener('click', function (event) {
      var nav = event.target.closest('[data-gotohome]');
      if (nav) { window.location.href = '/'; return; }
      var dest = event.target.closest('[data-gotodesk], [data-gotooffice], [data-gotohub]');
      if (dest) { window.location.href = dest.pathname; return; }
    });
    setInterval(tickClock, 15000);
    setInterval(strollTick, 2600);
    refreshState().then(function () {
      applySavedState();
      renderAll(true);
      if (state.watch) startWatch();
      else if (state.auto && !state.started) runOnce();
    });
    refreshLive();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
