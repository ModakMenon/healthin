/**
 * s3-client.js — AWS S3 ap-south-1
 * Stores: documents, workflows, masters config
 */

const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, ListObjectsV2Command } = require('@aws-sdk/client-s3');
const { Upload } = require('@aws-sdk/lib-storage');

const REGION = process.env.AWS_REGION || 'ap-south-1';
const BUCKET = process.env.S3_BUCKET  || 'health-uw-docs';

const s3 = new S3Client({
  region: REGION,
  ...(process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY
    ? { credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY } }
    : {}),
});

async function putBuffer(key, buffer, contentType = 'application/octet-stream') {
  await new Upload({ client: s3, params: { Bucket: BUCKET, Key: key, Body: buffer, ContentType: contentType } }).done();
  return `s3://${BUCKET}/${key}`;
}

async function getBuffer(key) {
  const res = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
  const chunks = [];
  for await (const c of res.Body) chunks.push(c);
  return Buffer.concat(chunks);
}

async function putJSON(key, obj) {
  await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: JSON.stringify(obj, null, 2), ContentType: 'application/json' }));
}

async function getJSON(key) {
  const buf = await getBuffer(key);
  return JSON.parse(buf.toString('utf-8'));
}

async function deleteKey(key) {
  await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key }));
}

async function listKeys(prefix) {
  const keys = [];
  let token;
  do {
    const res = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix: prefix, ContinuationToken: token }));
    for (const o of res.Contents || []) keys.push(o.Key);
    token = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (token);
  return keys;
}

// Workflow persistence
async function saveWorkflow(id, wf) { await putJSON(`workflows/${id}.json`, wf); }
async function loadWorkflow(id)      { return getJSON(`workflows/${id}.json`); }
async function listWorkflowsFromS3() {
  const keys = await listKeys('workflows/');
  const out  = [];
  for (const k of keys) { try { out.push(await getJSON(k)); } catch {} }
  return out;
}

// Document storage
async function saveDocument(workflowId, docId, buffer, mimeType) {
  const ext = mimeType === 'application/pdf' ? 'pdf' : mimeType.startsWith('image/') ? mimeType.split('/')[1] : 'bin';
  const key = `documents/${workflowId}/${docId}.${ext}`;
  await putBuffer(key, buffer, mimeType);
  return key;
}

// Masters config
async function saveMasters(type, data) { await putJSON(`masters/${type}.json`, data); }
async function loadMasters(type) {
  try { return await getJSON(`masters/${type}.json`); } catch { return null; }
}

module.exports = { putBuffer, getBuffer, putJSON, getJSON, deleteKey, listKeys, saveWorkflow, loadWorkflow, listWorkflowsFromS3, saveDocument, saveMasters, loadMasters, BUCKET, REGION };
