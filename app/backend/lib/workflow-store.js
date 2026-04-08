/**
 * workflow-store.js
 * In-memory workflow state with optional S3 persistence
 * No Redis, no BullMQ — simple and self-contained
 */

const { v4: uuidv4 } = require('uuid');

const store = new Map();   // workflowId → workflow object
let   s3    = null;

function initS3(s3Client) { s3 = s3Client; }

function persist(wf) {
  if (s3 && wf?.id) s3.saveWorkflow(wf.id, wf).catch(e => console.error('[Store] persist error:', e.message));
}

async function loadAll() {
  if (!s3) return 0;
  try {
    const items = await s3.listWorkflowsFromS3();
    let n = 0;
    for (const wf of items) { if (wf.id && !store.has(wf.id)) { store.set(wf.id, wf); n++; } }
    console.log(`[Store] Loaded ${n} workflow(s) from S3`);
    return n;
  } catch (e) { console.error('[Store] S3 load error:', e.message); return 0; }
}

// ── States ──
const S = {
  CREATED:      'created',
  PENDING_DOCS: 'pending_docs',
  DOCS_UPLOADED:'docs_uploaded',
  AI_PROCESSING:'ai_processing',
  AI_DONE:      'ai_done',
  RULE_DONE:    'rule_done',
  AUTO_APPROVED:'auto_approved',
  AUTO_REJECTED:'auto_rejected',
  COUNTER_OFFERED:'counter_offered',
  REFERRED:     'referred',
  UW_REVIEWING: 'uw_reviewing',
  UW_APPROVED:  'uw_approved',
  UW_REJECTED:  'uw_rejected',
  POLICY_ISSUED:'policy_issued',
};
exports.STATES = S;

function create(data) {
  const id = uuidv4();
  const wf = {
    id,
    proposal_id:   data.proposal_id  || `PROP-${Date.now()}`,
    proposer_name: data.proposer_name || '',
    age:           Number(data.age)   || 0,
    gender:        data.gender        || '',
    mobile:        data.mobile        || '',
    email:         data.email         || '',
    sum_insured:   Number(data.sum_insured) || 0,
    product:       data.product       || '',
    policy_term:   Number(data.policy_term) || 1,
    state:         S.CREATED,
    history:       [{ state: S.CREATED, ts: new Date().toISOString(), actor: 'system', note: 'Workflow created' }],
    documents:     [],
    extracted_data: null,
    rule_result:   null,
    ai_summary:    null,
    uw_decision:   null,
    uw_notes:      null,
    uw_officer:    null,
    policy_number: null,
    created_at:    new Date().toISOString(),
    updated_at:    new Date().toISOString(),
  };
  store.set(id, wf);
  persist(wf);
  return wf;
}

function get(id)    { return store.get(id) || null; }
function getAll()   { return Array.from(store.values()); }

function update(id, patch) {
  const wf = store.get(id);
  if (!wf) throw new Error(`Workflow ${id} not found`);
  Object.assign(wf, patch, { updated_at: new Date().toISOString() });
  store.set(id, wf);
  persist(wf);
  return wf;
}

function setState(id, state, actor = 'system', note = '') {
  return update(id, {
    state,
    history: [...(get(id)?.history || []), { state, ts: new Date().toISOString(), actor, note }],
  });
}

function addDocument(id, doc) {
  const wf = get(id);
  if (!wf) throw new Error(`Workflow ${id} not found`);
  wf.documents.push({ id: uuidv4(), ...doc, uploaded_at: new Date().toISOString() });
  wf.updated_at = new Date().toISOString();
  persist(wf);
  return wf;
}

function removeDocument(workflowId, docId) {
  const wf = get(workflowId);
  if (!wf) throw new Error(`Workflow ${workflowId} not found`);
  wf.documents = wf.documents.filter(d => d.id !== docId);
  wf.updated_at = new Date().toISOString();
  persist(wf);
  return wf;
}

function list(filters = {}) {
  let items = getAll();
  if (filters.state)  items = items.filter(w => w.state === filters.state);
  if (filters.search) {
    const q = filters.search.toLowerCase();
    items = items.filter(w => w.proposer_name?.toLowerCase().includes(q) || w.proposal_id?.toLowerCase().includes(q) || w.mobile?.includes(q));
  }
  return items.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
}

function stats() {
  const all  = getAll();
  const byState = {};
  for (const w of all) byState[w.state] = (byState[w.state] || 0) + 1;
  const approved  = (byState[S.AUTO_APPROVED] || 0) + (byState[S.UW_APPROVED] || 0) + (byState[S.POLICY_ISSUED] || 0);
  const rejected  = (byState[S.AUTO_REJECTED] || 0) + (byState[S.UW_REJECTED] || 0);
  const referred  = (byState[S.REFERRED] || 0) + (byState[S.UW_REVIEWING] || 0);
  const countered = byState[S.COUNTER_OFFERED] || 0;
  const pending   = (byState[S.CREATED] || 0) + (byState[S.PENDING_DOCS] || 0) + (byState[S.DOCS_UPLOADED] || 0);
  const processing= (byState[S.AI_PROCESSING] || 0) + (byState[S.AI_DONE] || 0) + (byState[S.RULE_DONE] || 0);

  // Avg TAT for completed cases
  const done = all.filter(w => [S.POLICY_ISSUED, S.AUTO_REJECTED, S.UW_REJECTED].includes(w.state));
  const avgTAT = done.length
    ? (done.reduce((s, w) => s + (new Date(w.updated_at) - new Date(w.created_at)), 0) / done.length / 3600000).toFixed(1)
    : 0;

  return { total: all.length, approved, rejected, referred, countered, pending, processing, by_state: byState, avg_tat_hrs: Number(avgTAT) };
}

module.exports = { create, get, getAll, update, setState, addDocument, removeDocument, list, stats, loadAll, initS3, STATES: S };
