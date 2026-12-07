# Skills Platform

```
client/   React + TypeScript + Vite app (TD admin, employee, manager, skip-level manager and BU HR views).
server/   Express API. Stores everything in MySQL 8.
scripts/  dev.mjs runs client and server together.
```

## Run

```
npm run install:all
cp server/.env.example server/.env     # then fill in the MySQL connection (see below)
npm run dev                            # client http://localhost:5173, API http://localhost:3001
```

The client proxies `/api` to the server, so there is no CORS setup.

## Database (MySQL 8)

The API needs a MySQL 8 database it can write to. Create an empty one and a user for it:

```sql
CREATE DATABASE skills_platform CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER 'skills'@'%' IDENTIFIED BY '<password>';
GRANT ALL ON skills_platform.* TO 'skills'@'%';
```

Then set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` and `DB_PASSWORD` in `server/.env` (`DB_SSL=true` if the server requires TLS).

- **Schema:** [server/db/schema.sql](server/db/schema.sql). The server applies it at start-up (every table is `CREATE TABLE IF NOT EXISTS`), so a new database needs no manual step. If MySQL cannot be reached the server stops with a message naming the host, database and user it tried.
- **Demo data:** an empty database is filled with the demo cohorts and employee progress the first time the server starts.
- **Existing JSON data:** to move data from the older file store (`server/data`) into MySQL, run `npm run db:import --prefix server`. It overwrites what it finds and can be re-run. The imported HRMS people file (`server/data/real/people.json`) stays a file.

| Area | Tables |
| ---- | ------ |
| Frameworks | `cohorts`, `cohort_versions` (version 0 is the draft), `framework_nodes`, `questions` |
| Employee assessment | `employee_assessments`, `self_ratings`, `test_attempts`, `test_attempt_questions`, `test_attempt_skills`, `test_attempt_violations` |
| Manager and skip level | `evaluations`, `evaluation_answers`, `calibrations`, `calibration_answers` |
| BU HR and reminders | `reminders`, `skip_manager_mappings`, `app_meta` |

## API

Routes are under `/api`: `auth`, `me` (employee), `team` (manager), `skip` (skip-level manager), `buhr` (BU HR) and `cohorts` (TD admin). `GET /api/health` is the liveness check. Sign-in is still the demo identity (`x-user-id` header); it has to be replaced with real authentication before production.
