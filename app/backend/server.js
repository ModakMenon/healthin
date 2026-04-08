/**
 * Health Insurance UW Automation Platform
 * AWS Bedrock (Nova Pro, ap-south-1) + S3 — no external queue/auth dependencies
 */

require('dotenv').config();
const express    = require('express');
const session    = require('express-session');
const cors       = require('cors');
const helmet     = require('helmet');
const compression= require('compression');
const morgan     = require('morgan');
const rateLimit  = require('express-rate-limit');
const multer     = require('multer');
const path       = require('path');
const { v4: uuidv4 } = require('uuid');

const s3       = require('./lib/s3-client');
const wfStore  = require('./lib/workflow-store');
const rules    = require('./lib/rule-engine');
const extractor= require('./lib/pphc-extractor');
const { findUser, requireAuth, requireRole } = require('./lib/auth');

const app  = express();
const PORT = process.env.PORT || 10000;
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:3000';
const IS_PROD = process.env.NODE_ENV === 'production';

// ── Middleware ──
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
app.set("trust proxy", 1);
app.use(compression());
app.use(morgan(IS_PROD ? 'combined' : 'dev'));
app.use(express.json({ limit: '20mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cors({ origin: [FRONTEND_URL, 'http://localhost:3000', /\.acc\.ltd$/], credentials: true }));
app.use('/api/', rateLimit({ windowMs: 15 * 60 * 1000, max: 300 }));
app.use(session({
  secret: process.env.SESSION_SECRET || 'dev-secret-change-in-prod',
  resave: false,
  saveUninitialized: false,
  cookie: { secure: false, httpOnly: true, maxAge: 86400000, sameSite: 'lax' },
}));

// File upload — PDF + images, 15 MB max
const ALLOWED_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/tiff'];
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_TYPES.includes(file.mimetype)) return cb(new Error(`File type not allowed: ${file.mimetype}`));
    cb(null, true);
  },
});

// Input sanitise
function sanitize(v) {
  if (typeof v === 'string') return v.replace(/[<>]/g, c => c === '<' ? '&lt;' : '&gt;').replace(/javascript:/gi, '');
  if (v && typeof v === 'object') { const o = {}; for (const [k, val] of Object.entries(v)) o[k] = sanitize(val); return o; }
  return v;
}
app.use((req, res, next) => { if (req.body) req.body = sanitize(req.body); next(); });

// Serve frontend static files
app.use(express.static(path.join(__dirname, 'frontend')));

// ── Auth routes ──
app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Username and password required' });
  const user = findUser(username, password);
  if (!user) return res.status(401).json({ error: 'Invalid credentials' });
  req.session.user = { username: user.username, name: user.name, role: user.role };
  res.json({ user: req.session.user });
});

app.post('/api/auth/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get('/api/auth/me', requireAuth, (req, res) => res.json({ user: req.user }));

// ── Health ──
app.get('/health', (req, res) => res.json({
  status: 'ok', version: '1.0.0', platform: 'Health UW Automation',
  timestamp: new Date().toISOString(),
  ai: 'AWS Bedrock Nova Pro (ap.amazon.nova-pro-v1:0)',
  region: process.env.AWS_REGION || 'ap-south-1',
}));

app.get('/api/health', requireAuth, (req, res) => res.json({
  status: 'ok',
  services: { s3: !!process.env.AWS_ACCESS_KEY_ID || true, bedrock: true, auth: true },
  workflow_count: wfStore.stats().total,
}));

// ── Workflow CRUD ──

// Create proposal workflow
app.post('/api/workflows', requireAuth, (req, res) => {
  const { proposer_name, age, gender, mobile, email, sum_insured, product, policy_term } = req.body;
  if (!proposer_name || !age) return res.status(400).json({ error: 'proposer_name and age are required' });
  const wf = wfStore.create({ proposer_name, age, gender, mobile, email, sum_insured, product, policy_term });
  wfStore.setState(wf.id, wfStore.STATES.PENDING_DOCS, req.user?.name || 'system', 'Awaiting PPHC documents');
  res.status(201).json(wf);
});

// List workflows
app.get('/api/workflows', requireAuth, (req, res) => {
  const { state, search, page = 1, limit = 20 } = req.query;
  let list = wfStore.list({ state, search });
  const total = list.length;
  const start = (Number(page) - 1) * Number(limit);
  list = list.slice(start, start + Number(limit));
  res.json({ total, page: Number(page), limit: Number(limit), data: list });
});

// Get single workflow
app.get('/api/workflows/:id', requireAuth, (req, res) => {
  const wf = wfStore.get(req.params.id);
  if (!wf) return res.status(404).json({ error: 'Workflow not found' });
  res.json(wf);
});

// Upload PPHC documents
app.post('/api/workflows/:id/documents', requireAuth, upload.array('documents', 10), async (req, res) => {
  const wf = wfStore.get(req.params.id);
  if (!wf) return res.status(404).json({ error: 'Workflow not found' });
  if (!req.files?.length) return res.status(400).json({ error: 'No files uploaded' });

  try {
    const saved = [];
    for (const file of req.files) {
      const docId = uuidv4();
      let s3Key = null;
      try {
        s3Key = await s3.saveDocument(wf.id, docId, file.buffer, file.mimetype);
      } catch (e) {
        console.warn('[Upload] S3 unavailable, storing metadata only:', e.message);
      }
      const doc = {
        id: docId,
        original_name: file.originalname,
        mime_type: file.mimetype,
        size_bytes: file.size,
        s3_key: s3Key,
        // Store buffer in memory if S3 not configured (dev mode)
        _buffer: s3Key ? null : file.buffer.toString('base64'),
      };
      wfStore.addDocument(wf.id, doc);
      saved.push({ id: docId, name: file.originalname, size: file.size });
    }
    wfStore.setState(wf.id, wfStore.STATES.DOCS_UPLOADED, req.user?.name || 'system', `${req.files.length} document(s) uploaded`);
    res.json({ uploaded: saved, workflow: wfStore.get(wf.id) });
  } catch (e) {
    console.error('[Upload] Error:', e);
    res.status(500).json({ error: e.message });
  }
});

// Delete a document
app.delete('/api/workflows/:id/documents/:docId', requireAuth, (req, res) => {
  try {
    const wf = wfStore.removeDocument(req.params.id, req.params.docId);
    res.json({ ok: true, workflow: wf });
  } catch (e) {
    res.status(404).json({ error: e.message });
  }
});

// ── AI Extraction + Rule Engine (synchronous) ──
app.post('/api/workflows/:id/process', requireAuth, async (req, res) => {
  const wf = wfStore.get(req.params.id);
  if (!wf) return res.status(404).json({ error: 'Workflow not found' });
  if (!wf.documents.length) return res.status(400).json({ error: 'Upload PPHC documents first' });

  // Combine text from all documents
  // In production: use AWS Textract or pdf-parse to extract text from PDFs
  // For now: use provided text field or document names as fallback
  const docText = req.body.document_text || wf.documents.map(d => d.original_name).join('\n');

  try {
    wfStore.setState(wf.id, wfStore.STATES.AI_PROCESSING, req.user?.name || 'system', 'AI extraction started');

    // Step 1: Extract medical data via Nova
    let extracted, tokens;
    try {
      const result = await extractor.extractPPHCReport(docText);
      extracted = result.data;
      tokens    = result.tokens;
    } catch (e) {
      console.error('[Process] Nova extraction failed:', e.message);
      // Fallback: use empty extraction with low confidence so rule engine refers
      extracted = { extraction_confidence: 0.1, personal: {}, vitals: {}, blood_sugar: {}, lipid_profile: {}, kidney_function: {}, declared_conditions: {} };
      tokens = { input: 0, output: 0 };
    }

    wfStore.update(wf.id, { extracted_data: extracted, ai_tokens: tokens });
    wfStore.setState(wf.id, wfStore.STATES.AI_DONE, 'system', 'AI extraction complete');

    // Step 2: Rule engine decision
    const ruleResult = rules.evaluate(extracted, wf);
    wfStore.update(wf.id, { rule_result: ruleResult });
    wfStore.setState(wf.id, wfStore.STATES.RULE_DONE, 'system', `Rule engine: ${ruleResult.decision}`);

    // Step 3: Auto-transition based on decision
    const decisionStateMap = {
      approve:      wfStore.STATES.AUTO_APPROVED,
      reject:       wfStore.STATES.AUTO_REJECTED,
      counter_offer:wfStore.STATES.COUNTER_OFFERED,
      refer:        wfStore.STATES.REFERRED,
    };
    const nextState = decisionStateMap[ruleResult.decision] || wfStore.STATES.REFERRED;
    wfStore.setState(wf.id, nextState, 'rule_engine', `Auto-decision: ${ruleResult.decision}`);

    // Step 4: Generate AI summary (non-blocking, best effort)
    try {
      const summary = await extractor.generateUWSummary(extracted, ruleResult, wf);
      wfStore.update(wf.id, { ai_summary: summary });
    } catch (e) {
      console.warn('[Process] Summary generation failed:', e.message);
    }

    res.json(wfStore.get(wf.id));
  } catch (e) {
    console.error('[Process] Fatal error:', e);
    wfStore.setState(wf.id, wfStore.STATES.REFERRED, 'system', `Processing error — manual review needed: ${e.message}`);
    res.status(500).json({ error: e.message, workflow: wfStore.get(wf.id) });
  }
});

// ── UW Review (manual decision override) ──
app.post('/api/workflows/:id/uw-review', requireRole('UW Officer', 'UW Admin', 'Super Admin'), (req, res) => {
  const wf = wfStore.get(req.params.id);
  if (!wf) return res.status(404).json({ error: 'Workflow not found' });

  const { decision, notes, loading_pct, exclusions } = req.body;
  if (!['approve', 'reject', 'counter_offer'].includes(decision)) return res.status(400).json({ error: 'decision must be approve|reject|counter_offer' });

  const stateMap = { approve: wfStore.STATES.UW_APPROVED, reject: wfStore.STATES.UW_REJECTED, counter_offer: wfStore.STATES.COUNTER_OFFERED };
  wfStore.setState(wf.id, wfStore.STATES.UW_REVIEWING, req.user?.name, 'UW review started');
  wfStore.update(wf.id, { uw_decision: decision, uw_notes: notes, uw_officer: req.user?.name, uw_reviewed_at: new Date().toISOString(),
    rule_result: wf.rule_result ? { ...wf.rule_result, loading_pct: loading_pct ?? wf.rule_result.loading_pct, exclusions: exclusions ?? wf.rule_result.exclusions } : wf.rule_result });
  wfStore.setState(wf.id, stateMap[decision], req.user?.name, notes || `UW decision: ${decision}`);
  res.json(wfStore.get(wf.id));
});

// Issue policy (post-approval)
app.post('/api/workflows/:id/issue-policy', requireRole('UW Admin', 'Super Admin'), (req, res) => {
  const wf = wfStore.get(req.params.id);
  if (!wf) return res.status(404).json({ error: 'Workflow not found' });
  const approved = [wfStore.STATES.AUTO_APPROVED, wfStore.STATES.UW_APPROVED, wfStore.STATES.COUNTER_OFFERED];
  if (!approved.includes(wf.state)) return res.status(400).json({ error: `Cannot issue policy from state: ${wf.state}` });
  const policy_number = `POL-${Date.now()}`;
  wfStore.update(wf.id, { policy_number });
  wfStore.setState(wf.id, wfStore.STATES.POLICY_ISSUED, req.user?.name, `Policy ${policy_number} issued`);
  res.json(wfStore.get(wf.id));
});

// ── Masters / UW Rules ──
app.get('/api/masters/uw-rules', requireAuth, (req, res) => {
  res.json(rules.getRules());
});

app.put('/api/masters/uw-rules', requireRole('UW Admin', 'Super Admin'), (req, res) => {
  try {
    rules.saveRules(req.body);
    if (s3) s3.saveMasters('uw-rules', req.body).catch(() => {});
    res.json({ ok: true, rules: rules.getRules() });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Analytics ──
app.get('/api/analytics', requireAuth, (req, res) => {
  const s = wfStore.stats();
  const all = wfStore.getAll();

  // Decision distribution
  const decisions = { approve: 0, reject: 0, counter_offer: 0, refer: 0 };
  for (const w of all) {
    if (w.rule_result?.decision) decisions[w.rule_result.decision] = (decisions[w.rule_result.decision] || 0) + 1;
  }

  // Recent 7-day trend
  const trend = {};
  for (let i = 6; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i);
    trend[d.toISOString().split('T')[0]] = 0;
  }
  for (const w of all) {
    const day = w.created_at?.split('T')[0];
    if (trend[day] !== undefined) trend[day]++;
  }

  res.json({ ...s, decisions, trend, timestamp: new Date().toISOString() });
});

// ── Audit trail ──
app.get('/api/workflows/:id/audit', requireAuth, (req, res) => {
  const wf = wfStore.get(req.params.id);
  if (!wf) return res.status(404).json({ error: 'Not found' });
  res.json({ workflow_id: wf.id, proposal_id: wf.proposal_id, history: wf.history });
});

// ── SPA fallback ──
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found' });
  res.sendFile(path.join(__dirname, 'frontend/index.html'));
});

// ── Error handler ──
app.use((err, req, res, next) => {
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: 'File too large. Max 15 MB.' });
  console.error('[Error]', err.message);
  res.status(500).json({ error: err.message || 'Internal server error' });
});

// ── Start ──
async function start() {
  // Try to load workflows from S3 (non-fatal if S3 not configured)
  if (process.env.AWS_ACCESS_KEY_ID || process.env.AWS_REGION) {
    wfStore.initS3(s3);
    await wfStore.loadAll();
  } else {
    console.log('[Server] AWS credentials not set — running in-memory only (no S3 persistence)');
  }

  app.listen(PORT, () => {
    console.log(`\n Health UW Automation Platform`);
    console.log(` Port     : ${PORT}`);
    console.log(` AI Model : ap.amazon.nova-pro-v1:0 (Bedrock, ap-south-1)`);
    console.log(` Auth     : ${process.env.SKIP_AUTH === 'true' ? 'DISABLED (SKIP_AUTH=true)' : 'Simple session auth'}`);
    console.log(` S3       : ${process.env.S3_BUCKET || 'health-uw-docs'}\n`);
  });
}

start().catch(e => { console.error('Startup error:', e); process.exit(1); });
