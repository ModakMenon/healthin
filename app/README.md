# Health Insurance UW Automation Platform

Zero-dependency NSTP underwriting automation using **AWS Bedrock (Amazon Nova Pro, ap-south-1)** and S3.

## What it does

- Manual proposal entry by PPHC Ops
- Manual PPHC PDF upload (drag & drop)
- AI extraction of 200+ medical parameters via Amazon Nova Pro
- Rule engine: auto Approve / Reject / Counter / Refer
- UW dashboard for referred cases
- UW Rules editor (no code changes needed)

## Stack

| Layer | Tech |
|-------|------|
| AI | AWS Bedrock — `ap.amazon.nova-pro-v1:0` (APAC cross-region, ap-south-1) |
| Storage | AWS S3 (ap-south-1) — optional, falls back to in-memory |
| Backend | Node.js 18+, Express, Multer |
| Auth | Simple session auth (swap for Azure AD later) |
| Frontend | Vanilla JS SPA, no framework |

## Quick Start

```bash
cd backend
cp ../.env.example .env
# Edit .env — set AWS keys and S3 bucket
npm install
npm start
# Open http://localhost:10000
# Login: admin / Admin@1234
```

## Running without AWS (dev mode)

Set `SKIP_AUTH=true` in `.env` and leave AWS keys blank.
The app runs fully in-memory — workflows are lost on restart, but everything else works.

## AWS Setup

1. Create S3 bucket `health-uw-docs` in `ap-south-1`
2. Go to AWS Console → Bedrock → Model access → Enable **Amazon Nova Pro**
3. IAM permissions needed:
   - `bedrock:InvokeModel` on `arn:aws:bedrock:ap-south-1::foundation-model/ap.amazon.nova-pro-v1:0`
   - `s3:GetObject`, `s3:PutObject`, `s3:ListBucket`, `s3:DeleteObject` on the bucket
4. On EC2/ECS: attach IAM Role (no keys needed)
5. Local/Render: set `AWS_ACCESS_KEY_ID` + `AWS_SECRET_ACCESS_KEY`

## Default Users

| Username | Password | Role |
|----------|----------|------|
| admin | Admin@1234 | Super Admin |
| uw_officer | UWOfficer@1 | UW Officer |
| uw_admin | UWAdmin@1 | UW Admin |
| pphc_ops | PPHCOps@1 | PPHC Ops |

## Adding Real Integrations Later

- **Source system**: Add `POST /api/intake/webhook` in server.js — calls `wfStore.create()`
- **Vendor API**: Add `POST /api/vendor-webhook/:vendorId` — calls `/api/workflows/:id/documents`
- **Azure AD**: Swap `lib/auth.js` for `lib/auth-azuread.js`
- **PDF text extraction**: Add `npm install pdf-parse` and call `pdfParse(buffer)` before `extractPPHCReport()`

## Project Structure

```
backend/
  server.js               Main Express app
  lib/
    bedrock-client.js     Nova Pro API wrapper
    pphc-extractor.js     AI extraction prompts
    rule-engine.js        UW decision logic
    workflow-store.js     In-memory store + S3 sync
    s3-client.js          S3 operations
    auth.js               Simple session auth
  config/
    uw-rules.json         Default UW rules
frontend/
  index.html              Main SPA dashboard
  login.html              Login page
```
