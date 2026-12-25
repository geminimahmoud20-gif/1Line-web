// =============================================================
//  Which team a visitor's request goes to, decided on the server from what the request itself says
//  (utils/leadRoutingEngine), with the teams set in the CRM. The desk a browser names is not used.
//  `fs` is a Firestore REST caller; tests/unit/lead-intake.test.mjs runs it against a fake database.
// =============================================================
import { plain } from './_merge-run.js';
import { routeLeadAutomatically } from '../src/utils/leadRoutingEngine.js';
import { DEFAULT_SOHAG_AREAS, mergeStoredAreas } from '../src/utils/areasData.js';
import { UNASSIGNED_DESK, normalizeAccess } from '../src/utils/accessModel.js';

const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

/** The areas the team added in the CRM have generated ids: their names come from settings, read only when needed */
async function areasFor(fs, areaId) {
  if (!areaId || DEFAULT_SOHAG_AREAS.some((a) => a.id === areaId)) return DEFAULT_SOHAG_AREAS;
  try {
    const r = await fs('GET', 'settings/areas_cms');
    const stored = r.ok ? plain(await r.json()).areas : null;
    return Array.isArray(stored) ? mergeStoredAreas(stored) : DEFAULT_SOHAG_AREAS;
  } catch { return DEFAULT_SOHAG_AREAS; }
}

/** The teams set in the CRM. Never set (404) is the starting teams; a failed read throws: a guess could name a team that no longer exists */
async function teamsConfig(fs) {
  const r = await fs('GET', 'settings/access');
  if (r.status === 404) return normalizeAccess(null);
  if (!r.ok) throw new Error(`access ${r.status}`);
  return normalizeAccess((await r.json())?.fields?.json?.stringValue);
}

/** Who a listing's own requests go to: a team id, `user:<uid>`, or '' (property_private is staff-only, so only the server can look) */
async function agentOfUnit(fs, propertyId) {
  const id = String(propertyId || '');
  if (!ID_RE.test(id)) return '';
  try {
    const r = await fs('GET', `property_private/${encodeURIComponent(id)}`);
    return r.ok ? String(plain(await r.json()).assignedAgent || '') : '';
  } catch { return ''; }
}

/**
 * { lead, unitAgent }: the request with its team (or «Unassigned»: anyone in the rotation), and the person the
 * listing names, for api/assign.js. Any failure leaves it «Unassigned», which every team sees.
 */
export async function routeVisitorLead({ fs, lead }) {
  const bare = { ...lead, assignedTo: UNASSIGNED_DESK };
  try {
    const [config, areas, agent] = await Promise.all([
      teamsConfig(fs),
      areasFor(fs, lead.area || lead.details?.area),
      agentOfUnit(fs, lead.propertyId || lead.details?.propertyId)
    ]);
    if (agent.startsWith('user:')) return { lead: routeLeadAutomatically(bare, [], config, { areas, rotate: false }), unitAgent: agent };
    if (agent && (config.teams || []).some((t) => t.id === agent && t.active !== false)) return { lead: { ...bare, assignedTo: agent }, unitAgent: '' };
    return { lead: routeLeadAutomatically(bare, [], config, { areas, rotate: false }), unitAgent: '' };
  } catch (e) {
    console.error('lead: routing failed', e?.message);
    return { lead: bare, unitAgent: '' };
  }
}
