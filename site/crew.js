/* Opportunity Desk crew: names, characters and inline SVG avatars.
   Shared by the landing page and the live desk. No external images or requests. */
(function () {
  'use strict';

  var CREW = [
    {
      id: 'milo',
      name: 'Milo',
      role: 'Mail Runner',
      seat: 'Collector',
      step: 'collect',
      blurb: 'Milo runs the night route. He opens Gmail or the sample inbox, picks up every new mail and files each one once. No duplicates, no private mail in logs.',
      out: '5 mails saved · 0 duplicates',
      avatar: { bg: ['#eaf0ff', '#c9d9ff'], skin: '#f3c9a5', hair: '#2f2a26', shirt: '#2557d6', style: 'cap', cap: '#2557d6' }
    },
    {
      id: 'tara',
      name: 'Tara',
      role: 'Chief Sorter',
      seat: 'Triage',
      step: 'triage',
      blurb: 'Tara reads every mail in seconds and puts it in one of three trays: urgent, opportunity or ignore. She also writes the title, organizer, link and deadline on a sticky note.',
      out: '2 urgent · 2 opportunity · 1 ignore',
      avatar: { bg: ['#e8f6ee', '#c3ead3'], skin: '#d9a273', hair: '#1f1c1a', shirt: '#157347', style: 'bun', accessory: 'headset' }
    },
    {
      id: 'rex',
      name: 'Rex',
      role: 'Fact Checker',
      seat: 'Researcher',
      step: 'research',
      blurb: 'Rex checks the web before you spend hours. He keeps real source links, lists competitors and gaps, and gives a build or skip verdict. No source link means no build.',
      out: '3 researched · sourced verdicts',
      avatar: { bg: ['#f0ecff', '#d9d0ff'], skin: '#f6d2b8', hair: '#6b4a2f', shirt: '#6a4bd8', style: 'short', accessory: 'glasses' }
    },
    {
      id: 'cora',
      name: 'Cora',
      role: 'Career Coach',
      seat: 'Coach',
      step: 'coach',
      blurb: 'Cora turns every urgent mail and opportunity into a prep kit: a short plan, a checklist, likely questions, talking points and questions to ask back.',
      out: '4 prep kits ready',
      avatar: { bg: ['#fff3e0', '#ffe0b8'], skin: '#8d5a3b', hair: '#1d1713', shirt: '#a85b00', style: 'long' }
    },
    {
      id: 'wren',
      name: 'Wren',
      role: 'Wordsmith',
      seat: 'Writer',
      step: 'writer',
      blurb: 'Wren writes short, polite reply drafts for urgent and opportunity mail. Wren has no send tool, so every draft stops at your approval gate.',
      out: '4 replies drafted · 0 sent',
      avatar: { bg: ['#eaf0ff', '#bcd0ff'], skin: '#f1c7a8', hair: '#b4532a', shirt: '#1a3fa6', style: 'beret', hat: '#2557d6', accessory: 'scarf' }
    },
    {
      id: 'mika',
      name: 'Mika',
      role: 'Megaphone',
      seat: 'Marketer',
      step: 'marketer',
      blurb: 'Mika turns build-verdict opportunities into one LinkedIn post and one short X post, using only the facts. They wait for your yes and are never posted for you.',
      out: '6 posts drafted · 0 posted',
      avatar: { bg: ['#fdeeec', '#ffd2cc'], skin: '#c98d63', hair: '#241b16', shirt: '#bd3a2f', style: 'spiky', accessory: 'headphones' }
    },
    {
      id: 'rhea',
      name: 'Rhea',
      role: 'Storyteller',
      seat: 'Reporter',
      step: 'reporter',
      blurb: 'Rhea writes the short morning report: what ran, deadlines, pending drafts, errors and your time baseline. She also sends it to Telegram when a bot is set.',
      out: '1 report · every morning',
      avatar: { bg: ['#f0ecff', '#d6c8ff'], skin: '#e8b48c', hair: '#4a2c1d', shirt: '#4c37a8', style: 'bob', accessory: 'earrings' }
    },
    {
      id: 'you',
      name: 'You',
      role: 'The Approver',
      seat: 'Approval gate',
      step: 'approve',
      blurb: 'Nothing leaves the desk until you press Approve. Edit any draft or reject it. The Telegram bot only listens to your chat, and the app has no send call at all.',
      out: '0 sent without a yes',
      avatar: { bg: ['#e8f6ee', '#c3ead3'], skin: '#f3c9a5', hair: '#2b211b', shirt: '#157347', style: 'neat', accessory: 'tie' }
    }
  ];

  function findCrew(id) {
    for (var i = 0; i < CREW.length; i += 1) if (CREW[i].id === id) return CREW[i];
    return CREW[0];
  }

  var avatarSeq = 0;

  function hairShape(a) {
    if (a.style === 'cap') {
      return '<path d="M17 24c0-9 6-14 15-14s15 5 15 14z" fill="' + a.cap + '"/>' +
        '<path d="M45 22h10a2.2 2.2 0 0 1 0 4.4H44z" fill="' + a.cap + '"/>' +
        '<circle cx="32" cy="10" r="2" fill="#fff" opacity=".85"/>';
    }
    if (a.style === 'beret') {
      return '<path d="M18 21c3-8 10-11 17-11 6 0 10 2 11 7-3 4-20 7-28 4z" fill="' + a.hat + '"/>' +
        '<path d="M23 18c5 2 12 2 18 0" fill="none" stroke="#fff" stroke-width="1.4" opacity=".5"/>' +
        '<circle cx="34" cy="7" r="2" fill="' + a.hat + '"/>';
    }
    if (a.style === 'spiky') {
      return '<path d="M17 27l2-9 5 4 4-9 5 8 5-5 3 11c-5-4-19-4-24 0z" fill="' + a.hair + '"/>';
    }
    if (a.style === 'bun') {
      return '<circle cx="32" cy="9" r="5.5" fill="' + a.hair + '"/>' +
        '<path d="M18 27c0-9 6-14 14-14s14 5 14 14c-4-5-8-6-14-6s-10 1-14 6z" fill="' + a.hair + '"/>';
    }
    if (a.style === 'long') {
      return '<path d="M17 31c0-11 6-17 15-17s15 6 15 17c0 9-1 14-3 17h-5l1-15c-4 2-12 2-16 0l1 15h-5c-2-3-3-8-3-17z" fill="' + a.hair + '"/>';
    }
    if (a.style === 'bob') {
      return '<path d="M17 31c0-11 6-17 15-17s15 6 15 17c0 4-2 6-5 7l-2-10c-4 2-12 2-16 0l-2 10c-3-1-5-3-5-7z" fill="' + a.hair + '"/>';
    }
    if (a.style === 'neat') {
      return '<path d="M18 25c0-8 6-13 14-13 7 0 12 4 14 10-5-3-10-4-15-4-5 0-9 1-13 4z" fill="' + a.hair + '"/>';
    }
    return '<path d="M18 27c0-9 6-14 14-14s14 5 14 14c-4-5-8-6-14-6s-10 1-14 6z" fill="' + a.hair + '"/>';
  }

  function accessoryShape(a) {
    if (a.accessory === 'headset') {
      return '<path d="M16 30a16 16 0 0 1 32 0" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/>' +
        '<rect x="13" y="27" width="5" height="9" rx="2.5" fill="#fff"/>' +
        '<rect x="46" y="27" width="5" height="9" rx="2.5" fill="#fff"/>' +
        '<path d="M46 36c0 4-4 5-8 5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/>';
    }
    if (a.accessory === 'glasses') {
      return '<circle cx="26" cy="28" r="4.6" fill="rgba(255,255,255,.35)" stroke="#17181c" stroke-width="1.8"/>' +
        '<circle cx="38" cy="28" r="4.6" fill="rgba(255,255,255,.35)" stroke="#17181c" stroke-width="1.8"/>' +
        '<path d="M30.6 28h2.8" stroke="#17181c" stroke-width="1.8"/>';
    }
    if (a.accessory === 'headphones') {
      return '<path d="M16 31a16 16 0 0 1 32 0" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round"/>' +
        '<rect x="12" y="27" width="6" height="10" rx="3" fill="#fff"/>' +
        '<rect x="46" y="27" width="6" height="10" rx="3" fill="#fff"/>';
    }
    if (a.accessory === 'earrings') {
      return '<circle cx="17" cy="34" r="2" fill="#fff"/><circle cx="47" cy="34" r="2" fill="#fff"/>' +
        '<path d="M27 46c3 3 7 3 10 0" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>';
    }
    if (a.accessory === 'tie') {
      return '<path d="M32 44l-4 4 4 10 4-10z" fill="#fff"/>' +
        '<path d="M25 43l7 4 7-4" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/>';
    }
    if (a.accessory === 'scarf') {
      return '<path d="M20 43c8 4 16 4 24 0l2 8c-8 3-20 3-28 0z" fill="#ffd166"/>' +
        '<path d="M43 49l4 11-5 1-2-10z" fill="#ffd166"/>';
    }
    return '';
  }

  function crewAvatar(id, size) {
    var c = findCrew(id);
    var a = c.avatar;
    var px = size || 48;
    avatarSeq += 1;
    var gid = 'od-av-' + c.id + '-' + avatarSeq;
    var eyes = a.accessory === 'glasses'
      ? '<circle cx="26" cy="28" r="1.6" fill="#1b1d23"/><circle cx="38" cy="28" r="1.6" fill="#1b1d23"/>'
      : '<circle cx="26.5" cy="28" r="1.7" fill="#1b1d23"/><circle cx="37.5" cy="28" r="1.7" fill="#1b1d23"/>';
    var face =
      '<circle cx="32" cy="28" r="14" fill="' + a.skin + '"/>' +
      hairShape(a) +
      eyes +
      '<path d="M27 34c3 3 7 3 10 0" fill="none" stroke="#1b1d23" stroke-width="1.8" stroke-linecap="round"/>';
    return '<svg width="' + px + '" height="' + px + '" viewBox="0 0 64 64" role="img" aria-label="' + c.name + ' avatar" style="display:block;border-radius:' + Math.round(px * 0.28) + 'px">' +
      '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0" stop-color="' + a.bg[0] + '"/><stop offset="1" stop-color="' + a.bg[1] + '"/></linearGradient></defs>' +
      '<rect width="64" height="64" rx="18" fill="url(#' + gid + ')"/>' +
      '<path d="M9 64c1-12 9-18 23-18s22 6 23 18z" fill="' + a.shirt + '"/>' +
      '<rect x="27" y="36" width="10" height="10" rx="4" fill="' + a.skin + '"/>' +
      face + accessoryShape(a) +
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
