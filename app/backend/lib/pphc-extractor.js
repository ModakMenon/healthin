/**
 * pphc-extractor.js
 * PPHC document extraction via Amazon Nova Pro (Bedrock)
 * Extracts medical parameters from uploaded PDF text
 */

const { callNova, callNovaRaw } = require('./bedrock-client');

async function extractPPHCReport(documentText) {
  const system = `You are a health insurance underwriting AI for Indian health insurance.
Extract all medical parameters from the PPHC report with high accuracy.
Return ONLY valid JSON — no preamble, no markdown fences, no explanation outside the JSON object.`;

  const prompt = `Extract all medical data from this PPHC (Pre-Policy Health Check) report. Return this exact JSON structure, filling every field. Use 0 or null for missing numeric values, empty string for missing text:

{
  "personal": {
    "name": "", "age": 0, "gender": "", "dob": "",
    "height_cm": 0, "weight_kg": 0, "bmi": 0.0,
    "bmi_category": "Normal|Underweight|Overweight|Obese",
    "blood_group": "", "examination_date": "", "examining_doctor": ""
  },
  "vitals": {
    "bp_systolic": 0, "bp_diastolic": 0,
    "bp_status": "Normal|Pre-hypertension|Stage1|Stage2|Stage3",
    "pulse_rate": 0, "spo2": 0.0, "temperature_f": 0.0
  },
  "blood_sugar": {
    "fasting_glucose": 0, "pp_glucose": 0, "hba1c": 0.0,
    "diabetes_status": "Normal|Pre-diabetic|Diabetic|Not tested"
  },
  "lipid_profile": {
    "total_cholesterol": 0, "hdl": 0, "ldl": 0,
    "triglycerides": 0,
    "lipid_status": "Normal|Borderline|High Risk"
  },
  "cbc": {
    "hemoglobin": 0.0, "wbc_count": 0, "platelet_count": 0,
    "hb_status": "Normal|Low|High"
  },
  "liver_function": {
    "sgot": 0, "sgpt": 0, "alkaline_phosphatase": 0,
    "bilirubin_total": 0.0,
    "liver_status": "Normal|Mildly Elevated|Significantly Elevated"
  },
  "kidney_function": {
    "serum_creatinine": 0.0, "urea": 0, "uric_acid": 0.0,
    "kidney_status": "Normal|Mildly Elevated|Significantly Elevated"
  },
  "thyroid": {
    "tsh": 0.0,
    "thyroid_status": "Normal|Hypothyroid|Hyperthyroid|Not tested"
  },
  "urine_analysis": {
    "protein": "Nil|Trace|1+|2+|3+",
    "sugar": "Nil|Trace|1+|2+|3+",
    "urine_status": "Normal|Abnormal"
  },
  "ecg": {
    "performed": false,
    "result": "Normal|Abnormal|Not done",
    "findings": ""
  },
  "chest_xray": {
    "performed": false,
    "result": "Normal|Abnormal|Not done",
    "findings": ""
  },
  "declared_conditions": {
    "diabetes": false, "hypertension": false, "heart_disease": false,
    "asthma": false, "copd": false, "kidney_disease": false,
    "liver_disease": false, "cancer": false, "hiv": false,
    "thyroid_disorder": false, "epilepsy": false, "other": []
  },
  "family_history": {
    "diabetes": false, "hypertension": false, "heart_disease": false,
    "cancer": false, "other": []
  },
  "lifestyle": {
    "smoking": "Never|Ex-smoker|Current",
    "alcohol": "Never|Occasional|Regular",
    "tobacco": "Never|Ex-user|Current"
  },
  "physician_notes": "",
  "overall_medical_status": "Fit|Substandard|Decline",
  "extraction_confidence": 0.85
}

Document text:
${documentText}`;

  return callNova(system, prompt, 8000);
}

async function generateUWSummary(extractedData, ruleResult, proposalData) {
  const system = `You are a senior health insurance underwriting advisor at an Indian insurance company.
Write a concise, professional underwriting summary for the UW officer reviewing this case.
Be factual, specific, and actionable. Max 200 words.`;

  const prompt = `Write a UW review summary for this case.

PROPOSAL:
Name: ${proposalData.proposer_name}, Age: ${proposalData.age}, Sum Insured: ₹${(proposalData.sum_insured/100000).toFixed(1)}L

KEY MEDICAL FINDINGS:
- BMI: ${extractedData?.personal?.bmi} (${extractedData?.personal?.bmi_category})
- BP: ${extractedData?.vitals?.bp_systolic}/${extractedData?.vitals?.bp_diastolic} (${extractedData?.vitals?.bp_status})
- HbA1c: ${extractedData?.blood_sugar?.hba1c}% (${extractedData?.blood_sugar?.diabetes_status})
- Cholesterol: ${extractedData?.lipid_profile?.total_cholesterol} mg/dL (${extractedData?.lipid_profile?.lipid_status})
- Creatinine: ${extractedData?.kidney_function?.serum_creatinine} mg/dL
- ECG: ${extractedData?.ecg?.result}
- Overall: ${extractedData?.overall_medical_status}

RULE ENGINE DECISION: ${ruleResult.decision.toUpperCase()}
Loading: ${ruleResult.loading_pct}%
Flags: ${ruleResult.reasons?.map(r => r.msg).join('; ')}

Write the summary covering: key risk factors, basis for the decision, what the UW officer should verify.`;

  const result = await callNovaRaw(system, prompt, 600);
  return result.text;
}

module.exports = { extractPPHCReport, generateUWSummary };
