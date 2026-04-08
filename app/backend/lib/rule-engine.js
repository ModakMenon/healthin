/**
 * rule-engine.js
 * Health UW rule engine — Approve / Reject / Counter / Refer
 * Rules loaded from config/uw-rules.json; editable via Masters API
 */

const fs   = require('fs');
const path = require('path');

const RULES_PATH = path.join(__dirname, '../config/uw-rules.json');
let _rules = null;

function getRules() {
  if (!_rules) {
    try { _rules = JSON.parse(fs.readFileSync(RULES_PATH, 'utf-8')); }
    catch { _rules = defaultRules(); }
  }
  return _rules;
}

function reloadRules() { _rules = null; return getRules(); }

function saveRules(rules) {
  fs.writeFileSync(RULES_PATH, JSON.stringify(rules, null, 2));
  _rules = rules;
}

const APPROVE = 'approve';
const REJECT  = 'reject';
const COUNTER = 'counter_offer';
const REFER   = 'refer';

function evaluate(extracted, proposal) {
  const r      = getRules();
  const flags  = [];
  let decision = APPROVE;
  let loading  = 0;

  const age   = Number(proposal?.age)                                  || 0;
  const bmi   = Number(extracted?.personal?.bmi)                       || 0;
  const bps   = Number(extracted?.vitals?.bp_systolic)                 || 0;
  const bpd   = Number(extracted?.vitals?.bp_diastolic)                || 0;
  const hba1c = Number(extracted?.blood_sugar?.hba1c)                  || 0;
  const creat = Number(extracted?.kidney_function?.serum_creatinine)   || 0;
  const chol  = Number(extracted?.lipid_profile?.total_cholesterol)    || 0;
  const si    = Number(proposal?.sum_insured)                          || 0;
  const conf  = Number(extracted?.extraction_confidence)               || 1;
  const dc    = extracted?.declared_conditions || {};

  const flag = (type, rule, msg) => {
    flags.push({ type, rule, msg });
    if (type === 'reject')                              decision = REJECT;
    else if (type === 'counter' && decision === APPROVE) decision = COUNTER;
    else if (type === 'refer'   && decision === APPROVE) decision = REFER;
  };

  // Age
  if (age > r.age.max_insurable) flag('reject', 'age_max', `Age ${age} exceeds max insurable age ${r.age.max_insurable}`);
  else if (age > r.age.loading_above) { loading += r.age.loading_pct; flags.push({ type: 'loading', rule: 'age', msg: `Age ${age}: ${r.age.loading_pct}% loading` }); }

  // BMI
  if (bmi > 0) {
    if      (bmi >= r.bmi.reject_above)  flag('reject',  'bmi_reject',  `BMI ${bmi.toFixed(1)} ≥ ${r.bmi.reject_above} — morbid obesity`);
    else if (bmi >= r.bmi.counter_above) { flag('counter', 'bmi_counter', `BMI ${bmi.toFixed(1)} — obesity, counter-offer`); loading += 25; }
    else if (bmi >= r.bmi.loading_above) { loading += r.bmi.loading_pct; flags.push({ type: 'loading', rule: 'bmi', msg: `BMI ${bmi.toFixed(1)}: ${r.bmi.loading_pct}% loading` }); }
  }

  // Blood pressure
  if (bps > 0) {
    if      (bps >= r.bp.reject_systolic  || bpd >= r.bp.reject_diastolic)  flag('reject',  'bp_reject',  `BP ${bps}/${bpd} — severe hypertension`);
    else if (bps >= r.bp.counter_systolic || bpd >= r.bp.counter_diastolic) { flag('counter', 'bp_counter', `BP ${bps}/${bpd} — stage 2, counter-offer`); loading += 30; }
    else if (bps >= r.bp.loading_systolic)                                   { loading += 15; flags.push({ type: 'loading', rule: 'bp', msg: `BP ${bps}/${bpd}: 15% loading` }); }
  }

  // HbA1c / diabetes
  if (hba1c > 0) {
    if      (hba1c >= r.diabetes.reject_above)  flag('reject',  'hba1c_reject',  `HbA1c ${hba1c}% — uncontrolled diabetes`);
    else if (hba1c >= r.diabetes.counter_above) { flag('counter', 'hba1c_counter', `HbA1c ${hba1c}% — poorly controlled`); loading += 40; }
    else if (hba1c >= r.diabetes.loading_above) { loading += r.diabetes.loading_pct; flags.push({ type: 'loading', rule: 'hba1c', msg: `HbA1c ${hba1c}%: ${r.diabetes.loading_pct}% loading` }); }
  }

  // Kidney
  if (creat > 0 && creat >= r.kidney.refer_above) flag('refer', 'creatinine', `Creatinine ${creat} mg/dL — refer for review`);

  // Cholesterol
  if (chol >= r.lipid.reject_above)  flag('reject',  'chol_reject',  `Cholesterol ${chol} — very high, decline`);
  else if (chol >= r.lipid.counter_above) { flag('counter', 'chol_counter', `Cholesterol ${chol} — high, counter`); loading += 20; }

  // Declared conditions
  if (dc.cancer)              flag('reject',  'cancer',  'Cancer history — decline');
  if (dc.hiv)                 flag('reject',  'hiv',     'HIV positive — decline');
  if (dc.heart_disease)       flag('refer',   'cad',     'Heart disease — refer');
  if (dc.kidney_disease)      flag('refer',   'ckd',     'Kidney disease — refer');
  if (dc.liver_disease)       flag('refer',   'liver',   'Liver disease — refer');
  if (dc.copd)                { flag('counter', 'copd', 'COPD — counter with exclusion'); loading += 35; }
  if (dc.epilepsy)            flag('refer',   'epilepsy','Epilepsy — refer');

  // High sum insured
  if (si > r.sum_insured.refer_above) flag('refer', 'high_si', `Sum insured ₹${(si/100000).toFixed(0)}L — senior UW review`);

  // Low extraction confidence
  if (conf < 0.6) flag('refer', 'low_confidence', `Low AI confidence (${(conf*100).toFixed(0)}%) — verify manually`);

  loading = Math.min(loading, 200);

  // Exclusions for counter offers
  const exclusions = [];
  if (dc.diabetes || hba1c >= 6.5)      exclusions.push('Diabetes and complications excluded — first 4 years');
  if (dc.hypertension || bps >= 140)    exclusions.push('Hypertension-related conditions excluded — first 2 years');
  if (dc.copd || dc.asthma)             exclusions.push('Respiratory conditions excluded — first 3 years');
  if (dc.heart_disease)                 exclusions.push('Cardiac conditions excluded — first 4 years');

  return {
    decision,
    reasons:      flags,
    loading_pct:  loading,
    exclusions:   decision === COUNTER ? exclusions : [],
    evaluated_at: new Date().toISOString(),
    rule_version: r.version || '1.0',
  };
}

function defaultRules() {
  return {
    version: '1.0',
    age:      { max_insurable: 65, loading_above: 45, loading_pct: 20 },
    bmi:      { loading_above: 27.5, counter_above: 32.5, reject_above: 40.0, loading_pct: 15 },
    bp:       { loading_systolic: 130, counter_systolic: 160, reject_systolic: 180, counter_diastolic: 100, reject_diastolic: 110 },
    diabetes: { loading_above: 6.5, counter_above: 9.0, reject_above: 12.0, loading_pct: 30 },
    kidney:   { refer_above: 1.5 },
    lipid:    { counter_above: 250, reject_above: 320 },
    sum_insured: { refer_above: 5000000 },
  };
}

module.exports = { evaluate, getRules, reloadRules, saveRules, APPROVE, REJECT, COUNTER, REFER };
