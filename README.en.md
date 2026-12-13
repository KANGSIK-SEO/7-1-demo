# Public-Domain Masterpiece Finder Chatbot (AITOOLLEARN-7-1)

A web chatbot (FastAPI) that, when asked in Korean about "masterpieces that can be used commercially," finds
grounding evidence in the **CC0 (public-domain) artwork DB** of MET and the Art Institute of Chicago and answers,
showing the original image and source link as a card.

**Service URL: https://art-chatbot-eight.vercel.app**

## 1. Project Overview
- **Problem**: Creators of PPTs, blogs, merchandise, and thumbnails have to check licensing one by one when looking
  for "masterpieces with no copyright worries." General-purpose chatbots cannot guarantee licensing or original
  image links.
- **Target users**: Designers, content creators, students, art beginners
- **Core scenario**: Log in → "3 landscape paintings with a spring feel, ones I can use commercially" → artwork
  cards (thumbnail, artist, year, CC0, original/source link) + a Korean-language description
- **Data**: [MET Open Access](https://metmuseum.github.io/), [Art Institute of Chicago API](https://api.artic.edu/docs/) (both CC0, no API key required)

## 2. System Architecture
```
Browser ─ /static (HTML/JS) ─┐
                              ├─ FastAPI (app/main.py, Vercel Function)
  POST /api/chat ─────────────┘    ├─ Auth: scrypt hash + HMAC-signed cookie (app/auth.py)
                                   ├─ chat.extract_intent → solar-pro3 (search condition JSON)
                                   ├─ art.search → data/art.db (read-only SQLite + FTS5)
                                   ├─ chat.compose_answer → solar-pro3 (evidence-grounded Korean answer)
                                   └─ db.execute → Turso (SQLite-compatible): users, chats
```
| Component | Role |
|---|---|
| `app/main.py` | Routing, input validation, logging, error responses |
| `app/chat.py` | Pipeline: question → search intent → DB search → generate answer |
| `app/llm.py` | Calls Upstage solar-pro3 (server-only, with a timeout configured) |
| `app/config.py` | **Only solar-pro3 is allowed; all model calls are blocked after 2027-04-01** |
| `app/db.py` | User/log DB (automatically chooses Turso or local SQLite) |
| `scripts/collect_*.py` | Collectors from public APIs into `data/art.db` |

Context retention: the same user's most recent `CONTEXT_TURNS` (5) Q/A pairs are included in the answer prompt.

## 3. API Specification
Errors are always `{"error": {"code": "...", "message": "..."}}`.

| Method | Path | Description |
|---|---|---|
| POST | `/api/auth/signup` | `{email, password(8+ chars)}` → 201, issues a session cookie |
| POST | `/api/auth/login` | Login → 200, session cookie |
| POST | `/api/auth/logout` | Deletes the cookie |
| GET | `/api/me` | Current user |
| POST | `/api/chat` | **Requires login**. Question → answer + artwork cards |
| GET | `/api/me/chats?limit=20&offset=0` | Retrieves my conversation log |
| GET | `/api/health` | Health check |

`POST /api/chat`
```json
// Request
{"message": "Find me 3 landscape paintings with a spring feel"}
// 200 response
{"chat_id": 12, "saved": true, "request_id": "7489f728",
 "reply": "[1] Spring in France — ...",
 "artworks": [{"id": 101, "source": "aic", "title": "Spring in France", "artist": "Robert William Vonnoh",
               "date_display": "1890", "image_url": "https://...", "source_url": "https://www.artic.edu/artworks/...",
               "license": "CC0"}]}
// Error example
{"error": {"code": "AI_TIMEOUT", "message": "The response is delayed. Please try again shortly."}}
```
Error codes: `UNAUTHENTICATED`(401) `EMPTY_MESSAGE`/`MESSAGE_TOO_LONG`(400) `RATE_LIMITED`(429, 30 per hour)
`AI_TIMEOUT`(504) `AI_ERROR`(502) `AI_EXPIRED`/`AI_MODEL_NOT_ALLOWED`/`AI_KEY_MISSING`(503) `DB_ERROR`/`ART_DB_ERROR`(503)

## 4. DB Structure
- `data/art.db` (read-only, included in the repo): `artworks`(source, source_id, title, artist, date_display, medium, subjects, image_url, source_url, license, is_public_domain …) + `artworks_fts`(FTS5). Schema: `db/schema.sql`
- Turso/SQLite (writes):
  - `users(id, email UNIQUE, password_hash, created_at)`
  - `chats(id, user_id → users.id, question, answer, status[ok|error], error_code, latency_ms, artwork_ids(JSON), created_at)`

**Guide to Inspecting the DB** (choose one or more)
1. Log-retrieval API: `curl -b cookies.txt https://<service>/api/me/chats`
2. SQL for inspection: `scripts/check_logs.sql` (`turso db shell <db-name> < scripts/check_logs.sql`)
3. Server logs: events `request_received`, `ai_call_start`, `ai_call_success|ai_call_failure`, `db_save_success|db_save_failure` are written to stdout (Vercel Logs).

## 5. Running / Deployment
```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
cp .env.example .env         # fill in the values
.venv/bin/uvicorn app.main:app --reload    # http://localhost:8000
.venv/bin/python -m pytest -q tests
```
**Running and verifying in a Linux (Ubuntu 24.04) environment**

Development was done on macOS; before deployment, the same code was verified by installing, testing, and running it in an Ubuntu 24.04 container.
```bash
docker build -t art-chatbot-ubuntu .
docker run --rm art-chatbot-ubuntu python -m pytest -q tests          # 14 passed (Ubuntu 24.04, Python 3.12)
docker run -d --rm -p 8000:8000 --env-file .env art-chatbot-ubuntu    # http://localhost:8000
```
Vercel Functions also run on a Linux runtime; deployment was run from a shell inside an Ubuntu 24.04 container (`deploy/Dockerfile`, Node + Vercel CLI).
```bash
docker build -t art-vercel-ubuntu deploy
docker run --rm -it -v vercel-auth:/root/.local/share -v vercel-auth-cfg:/root/.config -v "$PWD":/app art-vercel-ubuntu vercel login
docker run --rm -v vercel-auth:/root/.local/share -v vercel-auth-cfg:/root/.config -v "$PWD":/app art-vercel-ubuntu vercel deploy --prod --yes
```
For deploying directly onto an Ubuntu server without Vercel, install `apt install python3-venv`, follow the "Running" steps above, and keep `uvicorn` running continuously via systemd.

**Environment Variables** (see `.env.example`; never commit actual values)

| Name | Description |
|---|---|
| `UPSTAGE_API_KEY` | Upstage solar-pro3 key |
| `SECRET_KEY` | Session signing key (32+ random characters) |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | Turso DB. **Uses local `data/app.db` if not set** |
| `LLM_TIMEOUT_SECONDS` | AI call timeout (default 20) |

**Vercel + Turso Deployment**
```bash
turso db create art-chatbot && turso db show art-chatbot --url && turso db tokens create art-chatbot
vercel link && vercel env add UPSTAGE_API_KEY && vercel env add SECRET_KEY \
  && vercel env add TURSO_DATABASE_URL && vercel env add TURSO_AUTH_TOKEN
vercel deploy --prod
```

## 6. Collaboration Rules
Branches: `main` / `develop` / `feature/*`, all merges via PR. At least 10 meaningful commits per team member.

## 7. Team Member Roles and Individual Work Summary
| Name | Role | Work summary |
|---|---|---|
| Kangsik Seo | Planning, backend, DB, deployment | (in progress) |
| 4 team members | (to be filled in after agreement) | (each member fills in their actual work according to Git history) |

## 8. Handling Sensitive Information
- All keys are used only as environment variables, and `.env` is excluded via `.gitignore`. See `.env.example`.
- AI calls are performed only on the server, and keys are never exposed in responses or logs.
- **Model policy**: calling any model other than `solar-pro3` is blocked in code, and **all model calls are blocked after 2027-04** (`app/config.py`).
