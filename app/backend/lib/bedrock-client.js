/**
 * bedrock-client.js
 * AWS Bedrock — Amazon claude sonnet3( ap-south-1)
 * Model ID: anthropic.claude-3-sonnet-20240229-v1:0
 */

const { BedrockRuntimeClient, InvokeModelCommand } = require('@aws-sdk/client-bedrock-runtime');

const REGION   = process.env.AWS_REGION || 'ap-south-1';
const MODEL_ID = 'anthropic.claude-3-sonnet-20240229-v1:0';

const client = new BedrockRuntimeClient({
  region: REGION,
  ...(process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY
    ? { credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY } }
    : {}),
});

/**
 * callNova(systemPrompt, userPrompt, maxTokens?)
 * Returns { data, tokens, duration_ms }
 * data = parsed JSON object from model response
 */
async function callNova(systemPrompt, userPrompt, maxTokens = 8000) {
  const start = Date.now();

  // Nova uses the Converse-style messages API via InvokeModel
  const body = {
    system: [{ text: systemPrompt }],
    messages: [{ role: 'user', content: [{ text: userPrompt }] }],
    inferenceConfig: { max_new_tokens: maxTokens, temperature: 0 },
  };

  const cmd = new InvokeModelCommand({
    modelId:     MODEL_ID,
    contentType: 'application/json',
    accept:      'application/json',
    body:        JSON.stringify(body),
  });

  try {
    const raw  = await client.send(cmd);
    const resp = JSON.parse(Buffer.from(raw.body).toString('utf-8'));

    // Nova response structure: output.message.content[].text
    const text = (resp?.output?.message?.content || [])
      .filter(b => b.text)
      .map(b => b.text)
      .join('');

    const match = text.match(/\{[\s\S]*\}/);
    if (!match) throw new Error('No JSON found in Nova response');
    const data = JSON.parse(match[0]);

    return {
      data,
      tokens:      { input: resp?.usage?.inputTokens || 0, output: resp?.usage?.outputTokens || 0 },
      duration_ms: Date.now() - start,
    };
  } catch (err) {
    console.error('[Bedrock/Nova] Error:', err.message);
    throw err;
  }
}

/**
 * callNovaRaw(systemPrompt, userPrompt, maxTokens?)
 * Returns raw text — for summaries, free-text outputs
 */
async function callNovaRaw(systemPrompt, userPrompt, maxTokens = 2000) {
  const start = Date.now();
  const body = {
    system: [{ text: systemPrompt }],
    messages: [{ role: 'user', content: [{ text: userPrompt }] }],
    inferenceConfig: { max_new_tokens: maxTokens, temperature: 0 },
  };
  const cmd = new InvokeModelCommand({
    modelId: MODEL_ID, contentType: 'application/json', accept: 'application/json',
    body: JSON.stringify(body),
  });
  const raw  = await client.send(cmd);
  const resp = JSON.parse(Buffer.from(raw.body).toString('utf-8'));
  const text = (resp?.output?.message?.content || []).filter(b => b.text).map(b => b.text).join('');
  return { text, tokens: { input: resp?.usage?.inputTokens || 0, output: resp?.usage?.outputTokens || 0 }, duration_ms: Date.now() - start };
}

module.exports = { callNova, callNovaRaw, MODEL_ID, REGION };
