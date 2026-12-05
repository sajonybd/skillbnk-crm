import { TRY_TEST, SIZE_RULE } from '../config.js';
// Fit hints for a lead, worked out only from what is already recorded (headcount and job title).
// These are SUGGESTIONS for a person to check. Nothing here changes a lead, a verdict or a dropdown.
// Rules come from the outreach rules v8 and Part 23 (19 Nov 2026): more than 100 employees = big company (skip as a direct customer),
// a training center / training provider with more than 20 employees = skip (it already uses a solution),
// 10–100 is the right size for a company that trains its own staff, under 10 is nurture, and a contact who cannot decide cannot be a PURSUE lead.

const nums = (s) => (String(s ?? '').replace(/,/g, '').match(/\d+/g) || []).map(Number);

// -> { band: 'big' | 'sweet' | 'small' | 'unknown', lo, hi }
export function sizeOf(employees) {
  const n = nums(employees);
  if (!n.length) return { band: 'unknown' };
  const plus = /\+/.test(String(employees));
  const lo = n[0];
  const hi = plus ? Infinity : n.length > 1 ? n[1] : n[0];
  if (lo > SIZE_RULE.big_over) return { band: 'big', lo, hi };
  if (hi < 10) return { band: 'small', lo, hi };
  if (lo >= 10 && hi <= SIZE_RULE.big_over) return { band: 'sweet', lo, hi };
  return { band: 'unknown', lo, hi }; // a range that crosses a line, for example 11–200
}

const VP = /\b(vp|svp|evp|vice[- ]president)\b/i;
const LOW_FIRST = /\b(assistant|associate|coordinator|intern|receptionist)\b/i;
const DM = /\b(founder|co-?founder|owner|co-?owner|proprietor|ceo|chief|president|principal|managing (director|partner|member)|executive director|general manager|coo|cfo|cto)\b/i;
const MAYBE = /\b(head of|director|partner|vice[- ]president)\b/i;
const LOW = /\b(manager|specialist|trainer|instructor|analyst|administrator|recruiter|advisor|adviser|representative|supervisor|officer|educator|facilitator|team lead|generalist|executive assistant)\b/i;

// -> 'dm' | 'maybe' | 'low' | 'unknown'
export function authorityOf(title) {
  const t = String(title ?? '').trim();
  if (!t) return 'unknown';
  if (VP.test(t)) return 'maybe';
  if (LOW_FIRST.test(t)) return 'low';
  if (DM.test(t)) return 'dm';
  if (MAYBE.test(t)) return 'maybe';
  if (LOW.test(t)) return 'low';
  return 'unknown';
}

const SIZE_TEXT = {
  big: ['red', 'Over 100 employees: a big company. Suggest SKIP as a direct customer (cold outreach only).'],
  sweet: ['green', '10–100 employees: the right size for a company that trains its own staff.'],
  trainbig: ['red', 'Training center with more than 20 employees: it already uses an LMS or another solution. Suggest SKIP as a customer (cold outreach only).'],
  small: ['amber', 'Under 10 employees: suggest NURTURE unless a clear need is shown.'],
  unknown: ['grey', 'Headcount not clear: find it first (suggest QUALIFY, no invite yet).'],
};
const AUTH_TEXT = {
  dm: ['green', 'Title suggests a decision maker.'],
  maybe: ['amber', 'Director / VP / head: check whether they can decide.'],
  low: ['red', 'Title suggests they cannot decide: not a PURSUE lead. Find the owner or CEO.'],
  unknown: ['grey', 'Title does not show authority: check it.'],
};

// Extra signals, shown for information only. They never change the suggestion (location never qualifies a lead).
const MI = /\b(michigan|mich\.?)\b/i;
const TRAIN = /\b(train(ing|er|ers)?|learning|academy|coach(es|ing)?|education(al)?|school|workforce|instruct(ion|or|ors)?|certification|skills?|l&d|upskill\w*|onboarding)\b/i;
export function signalsOf(lead) {
  const state = String(lead.state || '').trim();
  const place = [lead.city, lead.state, lead.country].filter(Boolean).join(', ');
  const mi = MI.test(place) || /^mi$/i.test(state);
  const us = /united states|usa|^us$/i.test(String(lead.country || '')) || (!lead.country && !!state);
  const india = /\bindia\b/i.test(place);
  const competitor = COMPETITOR.test([lead.industry, lead.company, lead.title].join(' '));
  const loc = india ? ['red', 'India: strict screening (C19). Suggest SKIP unless there is clear evidence of active, structured training and decision-making authority.']
    : mi ? ['green', 'Michigan: first priority. Verify the location before writing "fellow Michigander".']
    : us ? ['amber', `Elsewhere in the USA${place ? ' (' + place + ')' : ''}: nurture and relationship first; no meeting without a conversation.`]
    : place ? ['amber', `Outside the USA (${place}): needs the owner's approval; India gets strict screening.`]
    : ['grey', 'Location not recorded: find it.'];
  const tr = TRAIN.test([lead.industry, lead.company].join(' '))
    ? ['green', 'Training-related by industry or company name. Check: do they SELL training (a provider) or train their own staff?']
    : ['grey', 'No training signal in the industry or company name: check what they do.'];
  return { competitor, loc_tone: loc[0], loc_text: loc[1], michigan: mi, india, train_tone: tr[0], train_text: tr[1], training: tr[0] === 'green' };
}

// Training center / academy / training provider: stricter than TRAIN above (that one is only an information signal).
const TRAIN_CENTER = /\b(train(ing|er|ers)?|academy|institute|coach(es|ing)?|e-?learning|school|bootcamp|education management|college|tutoring|learning cent(er|re))\b/i;
export function isTrainingCenter(lead) {
  return TRAIN_CENTER.test([lead.industry, lead.company].join(' '));
}
// -> 'over' | 'ok' | 'cross' | 'unknown' : headcount against the training-center line
function trainingSize(employees) {
  const { band, lo, hi } = sizeOf(employees);
  if (band === 'unknown' && lo === undefined) return 'unknown';
  if (lo > SIZE_RULE.training_center_over) return 'over';
  if (hi <= SIZE_RULE.training_center_over) return 'ok';
  return 'cross'; // the range crosses the line, for example 11–50: find the real headcount
}

// Competitors: companies that sell an LMS, e-learning or course-platform software. Not customers.
const COMPETITOR = /\b(lms|learning management|learning platform|e-?learning (platform|software|solutions?)|online course (platform|software)|course (platform|software)|training (software|platform)|ed-?tech|learning (technology|software))\b/i;
// Nonprofit / NGO: not excluded. What matters is where the money comes from (own earned income is good; donations are relationship only).
const NONPROFIT = /\b(non-?profits?|ngo|foundation|charit(y|ies|able)|associations?|philanthrop\w*|volunteer\w*|community (services|development|organization))\b/i;
export function nonprofitOf(lead) {
  return NONPROFIT.test([lead.industry, lead.company].join(' '));
}

// Industries with NO training angle at all: skip as a customer. Kept deliberately short (5 Dec 2026): the CEO's example is an accountant who does company tax
// documents, so there is no training need. Real estate, finance, insurance, staffing and marketing are NOT here: brokerages and agencies train their agents and
// we offer them AI video and agent training. Matches the INDUSTRY field only, never the company name. A lead already in a conversation is exempt (see fitOf).
const INDUSTRY_SKIP = /\b(accounting|legal services|law practice|government (administration|relations)|gambling|casinos?|defense|newspapers|motion pictures|animation)\b/i;
export function industrySkip(lead) {
  return INDUSTRY_SKIP.test(String(lead.industry ?? ''));
}

// Lookalike (5 Dec 2026): the leads we actually meet are of two kinds, plus partners.
//  'provider'    = small, founder-led training, coaching or education provider (John Bones, Bernie Desantis, Lee Gamelin, Terry Bean, Joaquin Frias).
//  'program_org' = a small nonprofit or community organization that runs its own programs and has staff to train (Jay Shop, Zaman International).
// Partners (Patrick, Tonja, Gary, Dieter, learning-tech founders) come from conversations, not from size or title, so they are not filtered for here.
// A suggestion to research, never a verdict. For a program_org, check where the money comes from: earned income and contracts are good, mostly grants is relationship only.
export function lookalikeKind(lead, f = {}) {
  const sig = signalsOf(lead);
  const size = f.size ?? sizeOf(lead.employees).band;
  const authority = f.authority ?? authorityOf(lead.title);
  if (sig.competitor || industrySkip(lead) || authority !== 'dm' || !(size === 'small' || size === 'sweet')) return '';
  if (sig.training) return 'provider';
  if (nonprofitOf(lead)) return 'program_org';
  return '';
}
export function isLookalike(lead, f = {}) {
  return lookalikeKind(lead, f) !== '';
}

// One suggestion from the two signals. A person confirms it.
export function fitOf(lead) {
  let size = sizeOf(lead.employees).band;
  // A nonprofit stays a nonprofit (100 limit), even with Academy or Institute in its name (owner, 19 Nov 2026). Only a training business counts as a training center.
  const trainCenter = isTrainingCenter(lead) && !nonprofitOf(lead);
  const tSize = trainCenter ? trainingSize(lead.employees) : 'n/a';
  const trainOver = tSize === 'over';
  if (trainOver) size = 'trainbig';
  const authority = authorityOf(lead.title);
  let suggest, why;
  // The big-company rule is for COLD outreach. A lead already in conversation, with a meeting, or past it, is an active relationship.
  const active = ['R', 'M'].includes(lead.outreach_status) || ['Replied', 'Meeting Booked', 'Meeting Done'].includes(lead.stage);
  if (trainOver && active) { suggest = 'qualify'; why = 'Training center with more than 20 employees, but already in an active conversation or meeting. The size rule is for cold outreach: do not close it. Continue and let the owner decide.'; }
  else if (size === 'big' && active) { suggest = 'qualify'; why = 'Over 100 employees, but already in an active conversation or meeting. The size rule is for cold outreach: do not close it. Continue and let the owner decide.'; }
  else if (signalsOf(lead).competitor && !active) { suggest = 'skip'; why = 'Looks like an LMS or e-learning software company: a competitor of skillBNK. Skip as a customer. Verify on the website first; if it is a real fit as a partner, ask the owner.'; }
  else if (industrySkip(lead) && !active) { suggest = 'skip'; why = 'Industry (' + String(lead.industry).trim() + ') has no training angle (CEO, 5 Dec 2026: for example an accountant who does company tax documents). Skip as a customer; check only if there is a clear partner or referral path.'; }
  else if (trainOver) { suggest = 'skip'; why = 'Training center with more than 20 employees (CEO rule, 19 Nov 2026): it already uses an LMS or another solution. Skip as a customer; the honest paths left are partner or AI video content.'; }
  else if (tSize === 'cross' && size !== 'big') { suggest = 'qualify'; why = 'Training center whose headcount range crosses 20 employees: find the real headcount first. Over 20 = skip.'; }
  else if (signalsOf(lead).india && !active) { suggest = 'skip'; why = 'Located in India: strict screening. Skip unless there is clear evidence of active, structured training and decision-making authority.'; }
  else if (size === 'big' && TRY_TEST.enabled && sizeOf(lead.employees).hi <= TRY_TEST.max_employees && !signalsOf(lead).training) {
    suggest = 'try';
    why = `Over 100 but up to ${TRY_TEST.max_employees} employees. Company employee training (approved 12 Nov 2026 as told by Shiblu): try it only if it trains its OWN staff, no LMS is found, there is a recurring training need and a path to the owner or an executive. Max ${TRY_TEST.per_person_per_week} per person per week.`;
  }
  else if (size === 'big') { suggest = 'skip'; why = authority === 'low' ? 'Big company and a contact who cannot decide.' : 'Big company (over 100 employees).'; }
  else if (size === 'small' && isLookalike(lead, { size, authority })) { suggest = 'qualify'; why = 'Under 10 employees, but a small training, coaching or education provider with a decision maker. This is the group our meetings come from (5 Dec 2026): verify on their own website that they deliver training and what they need.'; }
  else if (size === 'small') { suggest = 'nurture'; why = 'Under 10 employees.'; }
  else if (size === 'unknown') { suggest = 'qualify'; why = 'Headcount is missing or unclear.'; }
  else if (authority === 'low') { suggest = 'qualify'; why = 'Right size, but this contact probably cannot decide. Find the owner or CEO.'; }
  else if (authority === 'dm') { suggest = 'good'; why = 'Right size and a decision maker by title.'; }
  else { suggest = 'qualify'; why = 'Right size; check that this contact has authority.'; }
  const tryTest = suggest === 'try';
  return {
    ...signalsOf(lead), nonprofit: nonprofitOf(lead),
    np_text: nonprofitOf(lead) ? 'Looks like a nonprofit or NGO: not excluded. Check where the money comes from (own earned income and contracts = good; mostly grants, donations or government = relationship only), whether they train their own staff, and who pays for the training.' : '',
    size, authority, suggest, why,
    lookalike: !trainOver && suggest !== 'skip' && isLookalike(lead, { size, authority }),
    lookalike_kind: !trainOver && suggest !== 'skip' ? lookalikeKind(lead, { size, authority }) : '',
    size_tone: tryTest ? 'amber' : SIZE_TEXT[size][0], size_text: tryTest ? 'Over 100 employees, up to 200: a company employee training candidate (see the checklist).' : SIZE_TEXT[size][1],
    auth_tone: AUTH_TEXT[authority][0], auth_text: AUTH_TEXT[authority][1],
  };
}
