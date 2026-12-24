/* Opportunity Desk crew: names, characters and hand-drawn ink portraits.
   Shared by the landing page and the live desk. No external images or requests.
   Style: warm paper, black ink line art and one orange accent, framed like
   the round windows in the reference art. */
(function () {
  'use strict';

  var INK = '#1c1712';
  var PAPER = '#fbf6ee';
  var BG = '#f2e8da';
  var ORANGE = '#d9531f';
  var DARK = '#2b241d';

  var CREW = [
    {
      id: 'milo',
      name: 'Milo',
      role: 'Mail Runner',
      seat: 'Collector',
      step: 'collect',
      quote: 'Every mail gets one pickup. No duplicates, no private mail in the log.',
      blurb: 'Milo runs the night route. He opens Gmail or the sample inbox, picks up every new mail and files each one once. No duplicates, no private mail in logs.',
      out: '5 mails saved · 0 duplicates'
    },
    {
      id: 'tara',
      name: 'Tara',
      role: 'Chief Sorter',
      seat: 'Triage',
      step: 'triage',
      quote: 'Three trays: urgent, opportunity, ignore. I write the deadline on a note so you never hunt for it.',
      blurb: 'Tara reads every mail in seconds and puts it in one of three trays: urgent, opportunity or ignore. She also writes the title, organizer, link and deadline on a sticky note.',
      out: '2 urgent · 2 opportunity · 1 ignore'
    },
    {
      id: 'rex',
      name: 'Rex',
      role: 'Fact Checker',
      seat: 'Researcher',
      step: 'research',
      quote: 'No source link, no build verdict. I check the web before you spend a weekend.',
      blurb: 'Rex checks the web before you spend hours. He keeps real source links, lists competitors and gaps, and gives a build or skip verdict. No source link means no build.',
      out: '3 researched · sourced verdicts'
    },
    {
      id: 'cora',
      name: 'Cora',
      role: 'Career Coach',
      seat: 'Coach',
      step: 'coach',
      quote: 'You bring the ambition. I bring the checklist, the questions and the calm.',
      blurb: 'Cora turns every urgent mail and opportunity into a prep kit: a short plan, a checklist, likely questions, talking points and questions to ask back.',
      out: '4 prep kits ready'
    },
    {
      id: 'wren',
      name: 'Wren',
      role: 'Wordsmith',
      seat: 'Writer',
      step: 'writer',
      quote: 'Short, polite, ready. My hands are tied: I can draft, never send.',
      blurb: 'Wren writes short, polite reply drafts for urgent and opportunity mail. Wren has no send tool, so every draft stops at your approval gate.',
      out: '4 replies drafted · 0 sent'
    },
    {
      id: 'mika',
      name: 'Mika',
      role: 'Megaphone',
      seat: 'Marketer',
      step: 'marketer',
      quote: 'One build verdict, two posts. I write them; you decide if they go out.',
      blurb: 'Mika turns build-verdict opportunities into one LinkedIn post and one short X post, using only the facts. They wait for your yes and are never posted for you.',
      out: '6 posts drafted · 0 posted'
    },
    {
      id: 'rhea',
      name: 'Rhea',
      role: 'Storyteller',
      seat: 'Reporter',
      step: 'reporter',
      quote: 'One short report. Deadlines first, then the drafts waiting for your yes.',
      blurb: 'Rhea writes the short morning report: what ran, deadlines, pending drafts, errors and your time baseline. She also sends it to Telegram when a bot is set.',
      out: '1 report · every morning'
    },
    {
      id: 'you',
      name: 'You',
      role: 'The Approver',
      seat: 'Approval gate',
      step: 'approve',
      quote: 'Nothing leaves the desk until you press Approve. That is the whole trick.',
      blurb: 'Nothing leaves the desk until you press Approve. Edit any draft or reject it. The Telegram bot only listens to your chat, and the app has no send call at all.',
      out: '0 sent without a yes'
    }
  ];

  function findCrew(id) {
    for (var i = 0; i < CREW.length; i += 1) if (CREW[i].id === id) return CREW[i];
    return CREW[0];
  }

  /* ---------- shared parts ---------- */

  var BODY = 'M14 109 C 18 92 34 85 46 83 L74 83 C 86 85 102 92 106 109 Z';
  var HEAD = 'M60 23 C 73 23 81 33 81 47 C 81 61 73 73 60 73 C 47 73 39 61 39 47 C 39 33 47 23 60 23 Z';

  function s(d, extra) {
    return '<path d="' + d + '" fill="' + ((extra && extra.fill) || 'none') + '" stroke="' + ((extra && extra.stroke) || INK) +
      '" stroke-width="' + ((extra && extra.w) || 2.4) + '" stroke-linecap="round" stroke-linejoin="round"' +
      (extra && extra.op ? ' opacity="' + extra.op + '"' : '') + '/>';
  }

  function dot(x, y, rx, ry) {
    return '<ellipse cx="' + x + '" cy="' + y + '" rx="' + rx + '" ry="' + ry + '" fill="' + INK + '"/>';
  }

  function ears() {
    return '<path d="M40 45 C 34.5 44.5 34.5 55 40.5 56.5 Z" fill="' + PAPER + '" stroke="' + INK + '" stroke-width="2.4" stroke-linejoin="round"/>' +
      '<path d="M80 45 C 85.5 44.5 85.5 55 79.5 56.5 Z" fill="' + PAPER + '" stroke="' + INK + '" stroke-width="2.4" stroke-linejoin="round"/>';
  }

  function nose() {
    return s('M60 50 Q58 55.5 61 57', { w: 2.2 });
  }

  /* ---------- clothes ---------- */

  function clothesMilo() {
    return '<path d="M21 109 L67 82 L78 83 L36 109 Z" fill="' + DARK + '"/>' +
      '<path d="M29 109 L70 85" stroke="' + PAPER + '" stroke-width="1.2" stroke-dasharray="3 3" opacity=".55" fill="none"/>' +
      s('M47 83 L60 94 L73 83', { w: 2.4 }) +
      '<g transform="rotate(-6 60 97)"><rect x="51" y="90" width="18" height="12" rx="1.5" fill="' + PAPER + '" stroke="' + INK + '" stroke-width="2.2"/><path d="M51.5 91.5 L60 98 L68.5 91.5" fill="none" stroke="' + INK + '" stroke-width="1.8" stroke-linejoin="round"/></g>';
  }

  function clothesTara() {
    return '<path d="M46 82 L60 101 L74 82 Z" fill="' + PAPER + '" stroke="' + INK + '" stroke-width="2.4" stroke-linejoin="round"/>' +
      s('M51 82 L53 88 L60 93 L67 88 L69 82', { w: 2 }) +
      '<path d="M80 95 L89 92 L86 101 Z" fill="' + ORANGE + '" stroke="' + INK + '" stroke-width="1.8" stroke-linejoin="round"/>' +
      s('M40 86 L43 109', { w: 1.8, op: '.45' }) +
      s('M80 86 L77 109', { w: 1.8, op: '.45' });
  }

  function clothesRex() {
    return s('M46 83 L56 93 L60 88 L64 93 L74 83', { w: 2.4 }) +
      s('M50 86 L57 104', { stroke: ORANGE, w: 3 }) +
      s('M70 86 L63 104', { stroke: ORANGE, w: 3 }) +
      '<rect x="53.5" y="100" width="13" height="9" rx="2" fill="' + PAPER + '" stroke="' + INK + '" stroke-width="2.2"/>' +
      s('M56 104.5 L64 104.5', { w: 1.4, op: '.55' }) +
      '<circle cx="63" cy="102.8" r="1.2" fill="' + ORANGE + '"/>' +
      s('M40 88 L36 109', { w: 1.8, op: '.4' }) +
      s('M80 88 L84 109', { w: 1.8, op: '.4' });
  }

  function clothesCora() {
    return s('M46 83 L54 109', { w: 2.4 }) +
      s('M74 83 L66 109', { w: 2.4 }) +
      s('M52 83 L60 92 L68 83', { w: 2.2 }) +
      '<path d="M42 79 Q60 94 78 79 L76 90 Q60 102 44 90 Z" fill="' + ORANGE + '" stroke="' + INK + '" stroke-width="2.6" stroke-linejoin="round"/>' +
      s('M48 86 Q60 96 72 86', { w: 1.4, op: '.45' });
  }

  function clothesWren() {
    return '<path d="M42 81 Q60 94 78 81 L80 92 Q60 102 40 92 Z" fill="' + ORANGE + '" stroke="' + INK + '" stroke-width="2.6" stroke-linejoin="round"/>' +
      '<path d="M72 92 L77 109 L65 108 L68 93 Z" fill="' + ORANGE + '" stroke="' + INK + '" stroke-width="2.4" stroke-linejoin="round"/>' +
      s('M71 99 L77 100', { w: 1.5, op: '.65' }) +
      s('M68.5 104 L75.5 105', { w: 1.5, op: '.65' }) +
      s('M48 80 Q60 89 72 80', { w: 1.4, op: '.4' });
  }

  function clothesMika() {
    return '<path d="M44 85 L60 106 L76 85 Z" fill="' + PAPER + '" stroke="' + INK + '" stroke-width="2.4" stroke-linejoin="round"/>' +
      s('M52 83 L56 90 L60 87 L64 90 L68 83', { w: 2 }) +
      '<circle cx="45" cy="97" r="3.2" fill="' + ORANGE + '" stroke="' + INK + '" stroke-width="1.8"/>' +
      '<path d="M72 93 L73.5 97 L77.6 97 L74.3 99.5 L75.6 103.5 L72 101 L68.4 103.5 L69.7 99.5 L66.4 97 L70.5 97 Z" fill="' + ORANGE + '" stroke="' + INK + '" stroke-width="1.4" stroke-linejoin="round"/>' +
      s('M40 88 L35 109', { w: 1.8, op: '.4' }) +
      s('M80 88 L85 109', { w: 1.8, op: '.4' });
  }

  function clothesRhea() {
    return s('M46 83 L55 109', { w: 2.4 }) +
      s('M74 83 L65 109', { w: 2.4 }) +
      s('M52 83 L60 93 L68 83', { w: 2.2 }) +
      '<path d="M47 79 Q60 88 73 79 L73 85.5 Q60 94 47 85.5 Z" fill="' + ORANGE + '" stroke="' + INK + '" stroke-width="2.2" stroke-linejoin="round"/>';
  }

  function clothesYou() {
    return '<path d="M47 83 L60 101 L73 83 Z" fill="' + PAPER + '" stroke="' + INK + '" stroke-width="2.4" stroke-linejoin="round"/>' +
      s('M50 83 L54 90 L60 87 L66 90 L70 83', { w: 2 }) +
      '<path d="M57.5 85 L62.5 85 L61.4 90 L58.6 90 Z" fill="' + ORANGE + '" stroke="' + INK + '" stroke-width="1.8" stroke-linejoin="round"/>' +
      '<path d="M58.6 90 L61.4 90 L64.5 105 L60 109 L55.5 105 Z" fill="' + ORANGE + '" stroke="' + INK + '" stroke-width="2.2" stroke-linejoin="round"/>' +
      s('M42 86 L39 109', { w: 1.8, op: '.4' }) +
      s('M78 86 L81 109', { w: 1.8, op: '.4' });
  }

  /* ---------- hair, hats, accessories ---------- */

  function miloTop() {
    return '<path d="M40 39 C 43 34 50 32 56 34 C 60 31 66 31 70 34 C 75 32 80 35 81 40 C 73 36 48 36 40 39 Z" fill="' + INK + '"/>' +
      '<path d="M36 35 C 35 17 47 9 60 9 C 73 9 85 17 84 35 Z" fill="' + ORANGE + '" stroke="' + INK + '" stroke-width="3" stroke-linejoin="round"/>' +
      s('M60 9 L60 34', { w: 1.6, op: '.45' }) +
      s('M44 13 C 47 20 47 28 46 35', { w: 1.6, op: '.4' }) +
      s('M76 13 C 73 20 73 28 74 35', { w: 1.6, op: '.4' }) +
      '<path d="M83 30 C 95 29 104 33 107 39 C 97 37 88 36 80 37 Z" fill="' + INK + '" stroke="' + INK + '" stroke-width="2" stroke-linejoin="round"/>' +
      '<circle cx="60" cy="9" r="2.6" fill="' + INK + '"/>';
  }

  function taraTop() {
    return '<circle cx="60" cy="13" r="9" fill="' + INK + '"/>' +
      '<rect x="53.5" y="19.5" width="13" height="4.2" rx="2.1" fill="' + ORANGE + '" stroke="' + INK + '" stroke-width="1.4"/>' +
      '<path d="M39 44 C 39 26 48 17 60 17 C 72 17 81 26 81 44 C 75 35 68 32 60 32 C 52 32 45 35 39 44 Z" fill="' + INK + '"/>' +
      s('M36 43 C 34 20 86 20 84 43', { w: 4 }) +
      '<rect x="29.5" y="40" width="11" height="17" rx="5.5" fill="' + ORANGE + '" stroke="' + INK + '" stroke-width="2.6"/>' +
      '<rect x="79.5" y="40" width="11" height="17" rx="5.5" fill="' + ORANGE + '" stroke="' + INK + '" stroke-width="2.6"/>' +
      '<circle cx="35" cy="48.5" r="2" fill="' + INK + '"/>' +
      '<circle cx="85" cy="48.5" r="2" fill="' + INK + '"/>' +
      s('M35 57 C 38 65 45 68 52 67', { w: 2.6 }) +
      '<circle cx="53.5" cy="67" r="3.2" fill="' + INK + '"/>';
  }

  function rexTop() {
    return '<path d="M39 45 C 38 25 48 16 61 16 C 75 16 82 27 82 45 C 79 38 76 33 71 30 C 67 35 58 37 48 35 C 44 38 41 41 39 45 Z" fill="' + INK + '"/>' +
      s('M57 16 C 58 11 64 10 66 14', { w: 3 }) +
      '<circle cx="50.5" cy="48" r="8.5" fill="rgba(255,255,255,.45)" stroke="' + INK + '" stroke-width="3.2"/>' +
      '<circle cx="69.5" cy="48" r="8.5" fill="rgba(255,255,255,.45)" stroke="' + INK + '" stroke-width="3.2"/>' +
      s('M58.5 47.5 L61.5 47.5', { w: 3 }) +
      s('M42 45.5 L39 43.5', { w: 2.6 }) +
      s('M78 45.5 L81 43.5', { w: 2.6 }) +
      '<circle cx="22" cy="97" r="9.5" fill="' + PAPER + '" stroke="' + INK + '" stroke-width="3"/>' +
      s('M28.8 104 L35.5 110', { w: 4.2 }) +
      s('M17.5 94 Q19 90 23 89', { w: 1.8, op: '.5' });
  }

  function coraTop() {
    return '<path d="M36 56 C 32 72 33 88 37 97 C 40 85 40 70 40 60 Z" fill="' + INK + '"/>' +
      '<path d="M84 56 C 88 72 87 88 83 97 C 80 85 80 70 80 60 Z" fill="' + INK + '"/>' +
      '<path d="M39 42 C 42 25 51 18 62 18 C 73 18 81 25 82 40 C 76 31 68 30 58 33 C 50 35 44 38 39 42 Z" fill="' + INK + '"/>' +
      '<circle cx="35.5" cy="62" r="4.2" fill="none" stroke="' + ORANGE + '" stroke-width="2.6"/>' +
      '<circle cx="84.5" cy="62" r="4.2" fill="none" stroke="' + ORANGE + '" stroke-width="2.6"/>';
  }

  function wrenTop() {
    return '<path d="M39 44 C 36 52 36 60 39 66 C 41 58 41 52 43 46 Z" fill="' + INK + '"/>' +
      '<path d="M81 44 C 84 52 84 60 81 66 C 79 58 79 52 77 46 Z" fill="' + INK + '"/>' +
      '<path d="M40 40 C 43 30 50 26 58 27 C 64 24 72 25 77 30 C 80 32 81 36 80 41 C 74 36 68 34 60 35 C 52 36 45 38 40 40 Z" fill="' + INK + '"/>' +
      '<path d="M34 35 C 31 19 47 9 63 11 C 78 12 89 21 85 32 C 79 39 46 43 34 35 Z" fill="' + ORANGE + '" stroke="' + INK + '" stroke-width="3" stroke-linejoin="round"/>' +
      s('M60 11 Q61 6 65 6', { w: 3 }) +
      s('M37 33 C 48 39 74 37 84 31', { w: 1.6, op: '.5' });
  }

  function mikaTop() {
    return '<circle cx="43" cy="35" r="7" fill="' + INK + '"/>' +
      '<circle cx="52" cy="28" r="7.5" fill="' + INK + '"/>' +
      '<circle cx="63" cy="27" r="7.5" fill="' + INK + '"/>' +
      '<circle cx="73" cy="31" r="7" fill="' + INK + '"/>' +
      '<circle cx="79" cy="38" r="6" fill="' + INK + '"/>' +
      s('M32 42 C 30 16 90 16 88 42', { w: 5 }) +
      '<rect x="24.5" y="42" width="13" height="20" rx="6.5" fill="' + ORANGE + '" stroke="' + INK + '" stroke-width="2.8"/>' +
      '<rect x="82.5" y="42" width="13" height="20" rx="6.5" fill="' + ORANGE + '" stroke="' + INK + '" stroke-width="2.8"/>' +
      '<circle cx="31" cy="52" r="3" fill="' + INK + '"/>' +
      '<circle cx="89" cy="52" r="3" fill="' + INK + '"/>';
  }

  function rheaTop() {
    return '<path d="M38 42 C 42 26 51 20 61 20 C 72 20 80 27 82 42 C 76 33 68 31 59 33 C 51 34 44 37 38 42 Z" fill="' + INK + '"/>' +
      '<g transform="rotate(-24 78 31)"><rect x="72.5" y="28.5" width="11" height="4.6" rx="2.3" fill="' + ORANGE + '" stroke="' + INK + '" stroke-width="1.6"/></g>' +
      '<circle cx="37" cy="61.5" r="2.4" fill="' + ORANGE + '" stroke="' + INK + '" stroke-width="1.2"/>' +
      '<circle cx="83" cy="61.5" r="2.4" fill="' + ORANGE + '" stroke="' + INK + '" stroke-width="1.2"/>' +
      '<g transform="rotate(6 95 97)"><rect x="85" y="85" width="21" height="25" rx="3" fill="' + PAPER + '" stroke="' + INK + '" stroke-width="2.8"/>' +
      s('M89 93 L102 93', { w: 1.8, op: '.55' }) + s('M89 98 L102 98', { w: 1.8, op: '.55' }) + s('M89 103 L98 103', { w: 1.8, op: '.55' }) +
      '<circle cx="88" cy="89.5" r="1.6" fill="' + INK + '"/><circle cx="88" cy="95" r="1.6" fill="' + INK + '"/><circle cx="88" cy="100.5" r="1.6" fill="' + INK + '"/></g>' +
      s('M77 108 L95 89', { stroke: ORANGE, w: 4.4 }) +
      '<path d="M95 89 L100 83.5 L100 89.5 Z" fill="' + INK + '"/>';
  }

  function youTop() {
    return '<path d="M39 44 C 38 24 48 15 61 15 C 74 15 82 24 82 44 C 79 35 75 31 69 29 C 63 34 50 34 43 30 C 41 34 40 38 39 44 Z" fill="' + INK + '"/>' +
      '<circle cx="90" cy="98" r="12" fill="' + PAPER + '" stroke="' + INK + '" stroke-width="2.8"/>' +
      '<circle cx="90" cy="98" r="8.4" fill="none" stroke="' + ORANGE + '" stroke-width="2"/>' +
      s('M86 98 L89 102 L95 93', { stroke: ORANGE, w: 3 }) +
      '<rect x="43" y="42.5" width="15" height="10.5" rx="4" fill="rgba(255,255,255,.35)" stroke="' + INK + '" stroke-width="2.6"/>' +
      '<rect x="62" y="42.5" width="15" height="10.5" rx="4" fill="rgba(255,255,255,.35)" stroke="' + INK + '" stroke-width="2.6"/>' +
      s('M58 47.5 L62 47.5', { w: 2.4 });
  }

  /* ---------- faces ---------- */

  function faceMilo() {
    return s('M45 39 Q51 35 56 38', { w: 2.4 }) + s('M64 38 Q69 35 75 39', { w: 2.4 }) +
      dot(51.5, 47, 2.4, 3) + dot(68.5, 47, 2.4, 3) + nose() +
      '<path d="M51 60 Q60 71 69 60 Z" fill="' + INK + '" stroke="' + INK + '" stroke-width="2" stroke-linejoin="round"/>' +
      s('M55.5 66.5 Q60 68.5 64.5 66.5', { stroke: ORANGE, w: 2 });
  }

  function faceTara() {
    return s('M45.5 40 Q51 37 56 39.5', { w: 2.2 }) + s('M64 39.5 Q69 37 74.5 40', { w: 2.2 }) +
      dot(51.5, 47.5, 2.3, 2.9) + dot(68.5, 47.5, 2.3, 2.9) +
      s('M47.5 44.5 L46 43', { w: 1.6 }) + s('M72.5 44.5 L74 43', { w: 1.6 }) +
      nose() + s('M53 62 Q60 67.5 67 62', { w: 2.4 });
  }

  function faceRex() {
    return s('M44 36 Q50 33 56 35', { w: 2.6 }) + s('M64 35 Q70 33 76 36', { w: 2.6 }) +
      dot(50.5, 48, 2.2, 2.7) + dot(69.5, 48, 2.2, 2.7) +
      nose() + s('M54 63 Q60 66 66 63', { w: 2.4 });
  }

  function faceCora() {
    return s('M45 40 Q50 37 56 39', { w: 2.2 }) + s('M64 39 Q69 37 75 40', { w: 2.2 }) +
      s('M46.5 48 Q51 43.5 55.5 48', { w: 2.6 }) + s('M64.5 48 Q69 43.5 73.5 48', { w: 2.6 }) +
      nose() +
      '<path d="M50 60 Q60 74 70 60 Z" fill="' + INK + '" stroke="' + INK + '" stroke-width="2.2" stroke-linejoin="round"/>' +
      '<path d="M53 61.5 Q60 65 67 61.5 L66.5 64.5 Q60 67.2 53.5 64.5 Z" fill="' + PAPER + '"/>';
  }

  function faceWren() {
    return s('M45.5 40.5 Q51 37.5 56 39.5', { w: 2.2 }) + s('M64 39.5 Q69 37.5 74.5 40.5', { w: 2.2 }) +
      dot(51.5, 48, 2.2, 2.7) + dot(68.5, 48, 2.2, 2.7) +
      nose() + s('M54 63 Q60 67 66 63', { w: 2.3 });
  }

  function faceMika() {
    return s('M45 37.5 Q51 34 56 37.5', { w: 2.6 }) + s('M64 36 Q70 32 76 36.5', { w: 2.6 }) +
      dot(51.5, 47.5, 2.4, 3) + dot(68.5, 47.5, 2.4, 3) +
      nose() +
      '<path d="M51 60 Q60 72 69 60 Z" fill="' + INK + '" stroke="' + INK + '" stroke-width="2.2" stroke-linejoin="round"/>' +
      '<path d="M54 61.5 Q60 65 66 61.5 L65.5 64 Q60 66.5 54.5 64 Z" fill="' + PAPER + '"/>';
  }

  function faceRhea() {
    return s('M45 40 Q51 37.5 56 39.5', { w: 2.2 }) + s('M64 39.5 Q69 37.5 75 40', { w: 2.2 }) +
      dot(51.5, 47.5, 2.3, 2.9) + dot(68.5, 47.5, 2.3, 2.9) +
      nose() + s('M53 62 Q60 68 67 62', { w: 2.4 });
  }

  function faceYou() {
    return s('M45 38.5 Q51 36 56 38', { w: 2.4 }) + s('M64 38 Q70 36 75 38.5', { w: 2.4 }) +
      dot(50.5, 48, 2.2, 2.8) + dot(69.5, 48, 2.2, 2.8) +
      nose() + s('M53 62 Q60 67 67 62', { w: 2.4 });
  }

  var PARTS = {
    milo: { back: null, bodyFill: PAPER, clothes: clothesMilo, face: faceMilo, top: miloTop },
    tara: { back: null, bodyFill: DARK, clothes: clothesTara, face: faceTara, top: taraTop },
    rex: { back: null, bodyFill: PAPER, clothes: clothesRex, face: faceRex, top: rexTop },
    cora: {
      back: function () {
        return '<path d="M34 46 C 32 24 45 14 60 14 C 75 14 88 24 86 46 C 89 62 90 82 87 100 C 82 94 82 80 81 70 L 39 70 C 38 80 38 94 33 100 C 30 82 31 62 34 46 Z" fill="' + INK + '"/>';
      },
      bodyFill: PAPER, clothes: clothesCora, face: faceCora, top: coraTop
    },
    wren: { back: null, bodyFill: PAPER, clothes: clothesWren, face: faceWren, top: wrenTop },
    mika: {
      back: function () {
        return '<circle cx="42" cy="30" r="11" fill="' + INK + '"/><circle cx="60" cy="23" r="13.5" fill="' + INK + '"/>' +
          '<circle cx="78" cy="31" r="11" fill="' + INK + '"/><circle cx="35" cy="44" r="8.5" fill="' + INK + '"/><circle cx="85" cy="45" r="8.5" fill="' + INK + '"/>';
      },
      bodyFill: DARK, clothes: clothesMika, face: faceMika, top: mikaTop
    },
    rhea: {
      back: function () {
        return '<path d="M35 47 C 33 23 45 14 60 14 C 75 14 87 23 85 47 C 87 58 85 68 81 73 L 39 73 C 35 68 33 58 35 47 Z" fill="' + INK + '"/>';
      },
      bodyFill: PAPER, clothes: clothesRhea, face: faceRhea, top: rheaTop
    },
    you: { back: null, bodyFill: DARK, clothes: clothesYou, face: faceYou, top: youTop }
  };

  var avatarSeq = 0;

  function crewAvatar(id, size) {
    var c = findCrew(id);
    var p = PARTS[c.id] || PARTS.milo;
    var px = size || 48;
    avatarSeq += 1;
    var uid = 'od-' + c.id + '-' + avatarSeq;

    var art =
      '<rect x="11" y="11" width="98" height="98" fill="' + BG + '"/>' +
      '<path d="M11 96 C 34 88 86 88 109 96 L109 109 L11 109 Z" fill="' + ORANGE + '"/>' +
      s('M17 38 Q21 31 27 34 Q30 28 37 31 Q43 29 44 35', { w: 1.6, op: '.22' }) +
      s('M66 33 Q70 27 76 30 Q79 25 85 28', { w: 1.6, op: '.22' }) +
      (p.back ? p.back() : '') +
      '<path d="' + BODY + '" fill="' + p.bodyFill + '" stroke="' + INK + '" stroke-width="3" stroke-linejoin="round"/>' +
      '<g clip-path="url(#' + uid + '-body)">' + p.clothes() + '</g>' +
      '<path d="M47 68 L47 85 C 53 89 67 89 73 85 L73 68 Z" fill="' + PAPER + '" stroke="' + INK + '" stroke-width="2.6" stroke-linejoin="round"/>' +
      ears() +
      '<path d="' + HEAD + '" fill="' + PAPER + '" stroke="' + INK + '" stroke-width="3" stroke-linejoin="round"/>' +
      p.face() +
      p.top();

    return '<svg width="' + px + '" height="' + px + '" viewBox="0 0 120 120" role="img" aria-label="' + c.name + ', ' + c.role + ' — illustrated portrait" style="display:block;flex:none">' +
      '<defs>' +
        '<clipPath id="' + uid + '-clip"><rect x="11" y="11" width="98" height="98" rx="24"/></clipPath>' +
        '<clipPath id="' + uid + '-body"><path d="' + BODY + '"/></clipPath>' +
      '</defs>' +
      '<g clip-path="url(#' + uid + '-clip)">' + art + '</g>' +
      '<rect x="2" y="2" width="116" height="116" rx="33" fill="none" stroke="' + INK + '" stroke-width="3.4"/>' +
      '<rect x="6.5" y="6.5" width="107" height="107" rx="29" fill="none" stroke="#e3d4bf" stroke-width="2.2"/>' +
      '<rect x="11" y="11" width="98" height="98" rx="24" fill="none" stroke="' + INK + '" stroke-width="2.4"/>' +
      '</svg>';
  }

  function hydrateCrew(root) {
    var scope = root || document;
    Array.prototype.forEach.call(scope.querySelectorAll('[data-crew]'), function (el) {
      if (el.dataset.crewDone === '1') return;
      var size = Number(el.dataset.size) || 40;
      el.innerHTML = crewAvatar(el.dataset.crew, size);
      el.dataset.crewDone = '1';
    });
  }

  window.DESK_CREW = CREW;
  window.crewById = findCrew;
  window.crewAvatar = crewAvatar;
  window.hydrateCrew = hydrateCrew;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { hydrateCrew(); });
  else hydrateCrew();
})();
