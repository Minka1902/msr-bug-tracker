# Server Architecture

The API is a single Express 5 process (`server/`). It talks to PostgreSQL through `pg`, using raw parameterized SQL with no ORM. In production the same process serves the built client (`client/dist`), so the browser, the PWA and the API all share one origin.

## Layout

```
server/src
├── index.ts              # boot: migrate → listen
├── app.ts                # createApp(): middleware, /api router, static client
├── config.ts             # zod-validated env (.env loaded via process.loadEnvFile)
├── db/
│   ├── pool.ts           # Pool + query/queryOne/prepared/transaction helpers
│   ├── migrate.ts        # SQL migration runner (advisory lock, schema_migrations)
│   ├── migrateCli.ts
│   └── migrations/NNN_*.sql
├── lib/                  # httpError, logger, tokens, passwords, mailer, secretBox, storage, upload, position
├── middleware/           # session, originCheck, rateLimits, errorHandler
└── modules/<domain>/     # routes.ts (HTTP) + service.ts (SQL) per domain
                          # auth, twoFactor, users, aiKeys, invites, projects, statuses, labels,
                          # roles, members, tasks, comments, checklist, relations, attachments,
                          # importer, migrations, calendar, shopping, insights, search, connector, demo, dev,
                          # shop, agents, planner, telegram
```

Inside a module, `routes.ts` only parses input with shared zod schemas, runs permission checks, and calls a service. `service.ts` holds the SQL. Its SQL strings are consts at the top of the file, followed by the functions. A service never touches `req` or `res`, so tests and the demo generator can reuse it.

## Request lifecycle

```mermaid
flowchart LR
  A[Request] --> B[helmet + CSP]
  B --> C[json / cookies]
  C --> D{mutating?}
  D -- yes --> E[Origin check]
  D -- no --> F
  E --> F[session → req.user]
  F --> G[rate limit<br/>auth & demo routes]
  G --> H[zod validation]
  H --> I[loadProject / loadTask<br/>entity + permission mask<br/>in one indexed join]
  I --> J[permission check<br/>403 / 404]
  J --> K[service: SQL in a transaction<br/>+ activity rows]
  K --> L[JSON response]
  K -. throws .-> M[errorHandler]
```

- **404 vs 403.** A non-member gets `404` for any project or task URL, so the API never reveals that the entity exists. A member who lacks a permission gets `403` with `details.missing`, which lists the missing permission keys.
- **Errors.** `HttpError` carries a status and message. A `ZodError` becomes a `400` with field paths. A Postgres unique violation becomes `409`. Anything else is logged and returned as a generic `500`.

## Auth & sessions

- **Passwords** are hashed with argon2id (`@node-rs/argon2`) and must be 8–128 characters.
- **Session tokens** are 32 random bytes in an httpOnly, `SameSite=Lax` cookie. The cookie is `__Host-sid` with `Secure` in production and `sid` in dev. The database stores only `sha256(token)`, so a database leak does not expose live sessions.
- **Expiry** is rolling: 30 days, with `expires_at` refreshed at most once a day so most requests don't write.
- **Revocation.** Login rotates the session. Logout deletes the row. A password change revokes the user's other sessions, and a password reset revokes all of them.
- **Email verification and password reset** use single-use, expiring tokens, also stored hashed in `auth_tokens`. Unverified users can still sign in and see a banner.
- **CSRF.** Mutating requests must carry an `Origin` header matching `APP_URL` (on top of `SameSite=Lax`).
- **Two-factor sign-in.** Users can turn on authenticator-app 2FA (`otpauth`: SHA-1, 6 digits, 30-second steps, ±1 step). With 2FA on, `POST /auth/login` answers `{twoFactorRequired, ticket}`, a 10-minute single-use `auth_tokens` row. `POST /auth/login/2fa {ticket, code}` then accepts either an authenticator code or one of ten recovery codes. `totp_last_step` stops the same code being used twice.
- **Invites.** An invite link carries a random token, and only its hash is stored. Joining checks the invite's expiry, use count and revocation, then adds the member in one transaction. Registering from an invite accepts it automatically. If the invite was emailed to that same address, the email also counts as verified.
- **Rate limits.**
  - Login: 10 attempts per 15 minutes per IP+email.
  - Register, forgot and resend: 5 per hour.
  - Demo generation: 10 per hour.
  - 2FA codes, AI key checks, invites, invite previews, migrations, calendar connects and feed reads each have their own limit (`middleware/rateLimits.ts`).
- **Account enumeration.** Login errors are generic, and forgot-password always returns 200.

## Permissions

Each project has roles in `project_roles`, and each role stores an **integer bitmask** (flags in `shared/src/permissions.ts`). `loadProject` and `loadTask` return the caller's mask in the same query that resolves the entity, so a check is a single bitwise AND.

- **System roles.** Every project gets `owner`, `admin`, `member` and `viewer`. Only the owner role is locked: it has every permission and is the only role that can delete the project.
- **Custom roles** can be created, cloned, renamed, or deleted. Deleting a role moves its members to a replacement role you choose.
- **Field-level task checks.** `missingTaskPermissions()` is shared by the client and the server:
  - `statusId` / `position` → `task.transition`, or `task.transition_own` when the caller is the assignee (household children)
  - `assigneeId` → `task.assign_self`, or `task.assign_others` when anyone other than the caller is involved
  - any other field → `task.edit_own` (reporter or assignee) or `task.edit_any`
- **No escalation.** An actor can only grant a role, or edit a role's permissions, if the result is a subset of their own permissions (`mask & ~actorMask = 0`).

## Tasks

**Identifiers.** A task's identifier is `KEY-number`. The number comes from `UPDATE projects SET task_seq = task_seq + 1 … RETURNING`, inside the same transaction as the insert, so concurrent creates never collide. `GET /tasks/by-identifier/:identifier` resolves current numbers first, then `task_aliases`, so links to moved tasks keep working.

**Workflows and categories.** Each project has a `task` workflow and a `bug` workflow, each with its own statuses. Every status has a category (`backlog`, `todo`, `in_progress`, `done`), and the server only reasons in categories:

- Entering a `done` status sets `completed_at`; leaving one clears it. Progress, "active" and "overdue" all derive from this.
- Changing a task's type to or from `bug` moves it to the other workflow. The new status is the first one whose category matches, falling back in the order of `CATEGORY_FALLBACK` (for example `in_progress → todo → backlog → done`).
- Bulk status changes on a mixed selection send a category, and each task resolves it within its own workflow.
- `POST /tasks/:id/reopen` moves a done task to the first `todo` status of its workflow (falling back to `backlog`).

**Edits.** `PATCH /tasks/:id` checks permissions per field (see Permissions), diffs the old and new row, and writes all changes plus one multi-row activity insert in a single transaction. Clients update optimistically and roll back on error.

**Move and duplicate.** Moving a task to another project gives it the next number there, records the old identifier in `task_aliases`, and remaps status, labels and assignee:

- **Status** goes to a status of the same category in the target project.
- **Labels** are kept only when a label with the same name exists in the target project.
- **Assignee** is kept only if they are a member there.

Subtasks move with their parent, and so does the task's activity history. Duplicating copies the fields and labels, adds "(copy)" to the title, and copies the checklist with every item unchecked. It does not copy comments or attachments.

**Discussions.** Every module offers a `discussion` type with a `decision` field. A discussion can't enter a `done` status while its decision is blank:

- `createTask`, `updateTask` and `bulkUpdateTasks` check first and answer `400 Add a decision before closing KEY-3` with `details: { code: 'decision_required', tasks }`.
- The client's `useUpdateTask` catches that code, asks "What was decided?", and resends the same patch with the decision. Swiping one card does the same through the bulk route.
- `CHECK tasks_discussion_decision` covers every other path, such as a status category change or a status delete, and the error handler turns it into the same 400.
- Telegram closes one with `done KEY-12: decision`, and the AI connector takes a `decision` argument.

**Custom card types.** Every Startup project, and any project whose owner is on Pro (`cardTypesAllowed`), can add up to 30 card types in `project_card_types`.

- Each type works like a built-in `base` type, so workflows, statuses and bug fields don't change; `tasks.type` stays the base and `tasks.card_type_id` points at the custom type.
- A type lists who can create its cards (`create_role_ids`) and who can edit or move them (`edit_role_ids`). The owner always can.
- **Who can see** (`view_role_ids`, empty = everyone) hides a type's cards from every other role. The project owner and the card's assignee and reporter always see it, and `CHECK project_card_types_view_roles` keeps the create and edit roles inside the see roles. One predicate, `visibleTo(taskAlias, user)` in `modules/cardTypes/visibility.ts`, is added to every query that lists or counts cards: `buildTaskFilter` (list, board and its totals, my tasks, export, MCP `list_tasks`/`my_tasks`), subtasks, relations, search, dashboard and overview, activity, project stats, project calendar deadlines and the Telegram bot. `LOAD_TASK` applies it inline, so a hidden card answers 404 everywhere it is loaded by id. Bot group chats count as nobody: they never list, look up or get notified about restricted cards.
- `LOAD_TASK` returns the card's type and edit roles in the same query, so every edit guard (`assertCanPatchTask`, `assertCanEditTask`, delete, reopen, move) adds one array check. Bulk edits, moves and deletes check the locked rows they already hold.
- `moveTasks()` moves any number of tasks plus their subtasks in a fixed number of statements: one number reservation (`task_seq + n`), alias, row, label (matched by name), activity and parent-count statements. A selected subtask whose parent stays behind becomes top-level. The single-task move calls it with one id.
- Creating a card, switching a card to a type, and duplicating one check the type's create roles.
- Moving a card keeps its type when the target project has one with the same name and base. Recurring copies keep it. Deleting a type turns its cards back into the base type.
- Changing types needs `project.manage_workflow` and the plan (402 otherwise). Deleting them needs only the permission.
- A type filter value is either a built-in type, which matches cards without a custom type, or a card type id.

**Conclusions.** Software, Startup and Household projects (`hasConclusions`) have a Conclusions tab. `GET /projects/:key/conclusions?q=&before=&beforeId=&limit=` returns the decided discussions the user can see (custom types based on Discussion included), newest decision first with a keyset cursor on `(completed_at, id)`, plus, on the first page, the discussions still waiting for a decision. `q` matches the title or the decision. Other modules answer 404.

**Recurring tasks.** `tasks.recurrence` is `{freq, interval, rotate}`. When a recurring task enters a `done` status, `spawnRecurrences()` runs inside the same transaction. This covers single edits, board drags and bulk edits. For every finished task it:

- reserves the task numbers in one `UPDATE … task_seq + n`
- inserts the next occurrences with one `INSERT … SELECT FROM unnest`
- copies labels and checklists with one statement each
- clears `recurrence` on the finished tasks, so each one spawns exactly once

The next due date is computed by `nextOccurrence()` in `shared/src/recurrence.ts`:

- It steps forward from the old due date, not from the completion date.
- It skips dates that are already past, using the actor's timezone.
- Monthly steps clamp to the last day of the month.

The assignee moves to the next person in `rotate`, or is cleared if that person has left the project.

**Counters.** Board cards render from denormalized counters on `tasks`, so the board query never joins comments, files or checklists. Each counter changes in the same transaction as the row it counts. Subtask counters on parents are recomputed with one `UPDATE … FROM (aggregate)` for every affected parent (`REFRESH_PARENTS`), which also covers moves, deletes and status changes.

**Board.** `GET /projects/:key/board?workflow=` returns every column in one query: `row_number() OVER (PARTITION BY status_id ORDER BY position)` caps each column at 100 cards and reports the true total, and "Show more" fetches the next page of one column. Positions are fractional-index strings (`COLLATE "C"`), so a drag updates one row.

**Filters.** List, Bugs, Board and My Tasks share `buildTaskFilter()`, which builds parameterized SQL for:

- status, category, type, priority, severity, assignee (`me` and `none` included) and label
- due and created date ranges, overdue, blocked, hide-completed and top-level only
- `q`, matched as an exact identifier, a prefix full-text match, or an escaped `ILIKE`

Sorting maps a whitelisted key to SQL (`sortSql`), always with `t.number DESC` as the tiebreaker.

## Collaboration

- **Comments** support one level of replies. Authors can edit and delete their own; `comment.moderate` lets others delete them. Attachments pasted into a comment are linked to it.
- **Checklist items** use fractional positions, like board cards.
- **Relations** are `relates` (symmetric, stored in canonical id order so A→B and B→A are the same row) or `duplicates` (directional). Each pair is unique per type. `blocks` exists in the enum for Phase 2.
- **Carry over:** each hour, unfinished household tasks with `carry_over` that are past their due date move to today (`tasks/carryOver.ts`), before the priority schedule runs. A carry-over failure is logged on its own and doesn't stop the schedule.
- **Attachments:** see Uploads & storage. Image pastes in any rich-text field upload first and insert a link to the stored file into the markdown. Create and Comment wait for a running upload. Images inside pasted web content are saved too: embedded ones upload as files, and `https` ones are copied by `POST /attachments/from-url`. One that can't be copied becomes a link. Files of a done card are deleted 7 days after it's done (`ATTACHMENT_RETENTION_DAYS`, the hourly `purgeDoneAttachments`), including images in its text. Their rows stay with `purged_at`: an image link then serves an "Image deleted" SVG, and any other file answers `410`.

## Claude and ChatGPT connector

`modules/connector` makes the app a remote **MCP server** with its own **OAuth 2.1** authorization server, so Claude (custom connectors) and ChatGPT (developer-mode connectors) can sign in as a user and work with their data. Neither client lets you paste a token, so this is the only way in.

**Discovery.** The routes sit at the site root, outside `/api` and its Origin check, because Claude's and ChatGPT's servers call them directly:

- `GET /.well-known/oauth-authorization-server` and `GET /.well-known/oauth-protected-resource[/mcp]`
- `POST /oauth/register` (dynamic client registration), `GET /oauth/authorize`, `POST /oauth/token`, `POST /oauth/revoke`. They live under `/oauth/` because `/register` is the app's sign-up page
- `POST /mcp` (Streamable HTTP). Without a valid token it answers `401` with `WWW-Authenticate: Bearer … resource_metadata=…`, which starts the sign-in.

The OAuth endpoints come from `@modelcontextprotocol/sdk` (`mcpAuthRouter`, `requireBearerAuth`), on top of our Postgres-backed provider in `oauth.ts`.

**Sign-in.**

1. `/oauth/register` stores the client. Redirect URIs must be `https`, or `http` on localhost. A client secret, if any, is sealed with `secretBox` and never expires, so a connector keeps working.
2. `/oauth/authorize` checks the client and redirect URI, then seals the request (client, redirect URI, PKCE challenge, state, scopes, 10-minute expiry) and redirects to the consent page `/connect/authorize?request=…`. Nothing is stored yet.
3. The consent page needs a normal session; signed-out users go through login and come back. It shows the app's name and the host it returns to, and offers **Read only** or **Read and write**. `POST /api/connector/authorize` (Origin-checked, refused while impersonating) stores a hashed, single-use code for 5 minutes and returns the redirect with `code` and `state`. Cancel returns `error=access_denied`.
4. `/oauth/token` verifies PKCE (S256), then consumes the code and creates the grant in one statement.

**Tokens.** A grant row holds `sha256` hashes of an access token (1 hour) and a refresh token (60 days, rolling). Refreshing rotates both in one `UPDATE … RETURNING`, so an old refresh token stops working. Each MCP request costs one indexed lookup joined to `users`; `last_used_at` is written at most once an hour. Changing or resetting the password deletes all grants together with the sessions. An hourly job purges expired codes and grants. Settings → Connected apps lists grants and disconnects them.

**Tools.** Every request builds a stateless `McpServer` (JSON responses, no session id) for the token's user. Write tools are only registered when the grant has the `write` scope, so a read-only connection never sees them.

| Scope | Tools                                                                                                                                                                    |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| read  | `list_projects`, `search` and `fetch` (in the shape ChatGPT's deep research expects), `list_tasks`, `my_tasks`, `get_attachment`, `list_shopping_lists`, `list_calendar` |
| write | `create_task`, `update_task`, `add_comment`, `add_checklist_items`, `add_shopping_items`, `check_shopping_items`, `create_event`                                         |

- There are no delete tools.
- Tools take names, not ids: status names or categories, label names, and assignees as `me`, an email or a member's name. `refs.ts` resolves them with one query per project, and an unknown name errors with the valid options.
- Tools run the same guards and services as the HTTP routes (`findTaskByIdentifier`, `assertCanPatchTask`, `assertCanAssignOnCreate`, `createEvent`), so roles, 404s for non-members and archived projects behave exactly as in the app. A failed guard comes back as a tool error, not an HTTP error.
- Every item carries an app `url`, so the assistant can link to it.
- **Files.** `fetch` lists a card's files, and `get_attachment` opens one by id or by the `/api/attachments/…` link in a text: images up to 3.5 MB come back as an image block, text up to 100 KB as text. Every file also gets `GET /api/files/:id?exp=&sig=`, a link that works for 1 hour without a session. `sig` is an HMAC of the id and the expiry with the server's encryption key, and the route is rate limited by IP.
- **Project instructions.** Each handler adds the keys of the projects it touched to a per-call set. `run()` then loads those projects' `ai_start` and `ai_finish` in one query, and only when the set isn't empty. It answers `[start blocks…, JSON, finish blocks…]`, each block headed `KEY instructions, before you start:` or `…, when you finish:`. Discovery tools (`list_projects`, `search`) add nothing, and errors come back without instructions.
- `type` arguments accept a built-in type or a project's card type name, and results show a custom type by name with `worksLike`.

## Insights & search

- **Dashboard** (`GET /dashboard`) runs three queries in parallel. A CTE scopes them to the caller's projects, then computes totals, 14-day created and completed trends (`generate_series` joined to daily counts), per-project stats, high-priority bugs, upcoming deadlines and recent activity.
- **My Tasks** (`GET /me/tasks`) returns open and recently completed tasks assigned to the caller across projects. The client groups them by deadline, project, priority or status.
- **Project overview and activity:** the overview returns stats, status and priority breakdowns and trends. The activity feed is keyset-paginated (`?before=<id>&limit=`) on `task_activity (project_id, created_at DESC)`.
- **Search** (`GET /search?q=`) runs a project query and a task query in parallel, both limited to the caller's memberships. Tasks match an exact identifier first, then a prefix `tsquery`, an escaped `ILIKE`, or trigram `<%` (word similarity at least 0.5, set on the pool connection, so `pricng` still finds "Pricing"). Results are ranked by exact match, then `ts_rank`, then recency.

## Uploads & storage

- **Limits.** `multer` writes uploads to a temp location, capped at `MAX_UPLOAD_MB` per file and 10 files per request.
- **Type check.** The real type comes from the file's magic bytes (`file-type`). The allowlist is: png, jpeg, gif, webp, mp4, webm, mov, pdf, zip, and text formats. SVG and HTML are always rejected.
- **Storage.** Files are stored under `UPLOAD_DIR` with random keys outside the web root, and served only through an authorized route with `X-Content-Type-Options: nosniff`. Non-images are sent as downloads.
- **Deletion.** When a task or project is deleted, its files are removed after the transaction commits.
- **Pending uploads.** Uploads made before a task exists (`task_id IS NULL`) are linked when the task is created. Pending uploads older than 24h are purged every hour.

## Households and shopping

A project's `kind` is `software`, `household` or `event`, fixed when the project is created. `createProject` seeds a household with:

- the family roles: Owner, Parent, Child and Guest (see `docs/database.md`)
- the statuses To do, Doing and Done
- the starter labels Kitchen, Laundry, Outdoor, School and Pets
- a Groceries list

The client offers chore, errand, task and discussion (`MODULE_META.household.taskTypes`), and the API refuses any type the project's module doesn't have. Imports and cards moved in from another project become a `task` instead. The bug workflow's rows stay in the database but only show (`SHOWN_STATUS`) in modules with bugs, or while a project still holds an older bug card. Its tabs are Home, Chores (the board grouped by person), All tasks, Shopping, Calendar, Activity and Settings.

`modules/shopping` serves lists and items under `/projects/:key/lists`:

- Every list and item belongs to a project, and non-members get 404, as everywhere else.
- Reads need membership. Writes need `lists.edit`.
- Each write answers with the whole updated list in one query, items aggregated with `json_agg`.
- `GET …/lists/live` is a Server-Sent Events stream, so everyone with the Shopping page or the household Home open sees changes at once. Postgres triggers (migration 032) `NOTIFY` the project id on every change, whether it came from the web app, a bot or an AI agent. One `LISTEN` connection per server (`shopping/live.ts`) passes it on to the open streams.
- The stream only says "changed", never what changed. The client then fetches the lists the normal way, so permissions are checked on every read. It also refetches after each reconnect, and every 60 seconds in case the stream can't connect.

### Weather

`modules/weather` shows the forecast of one town per household (`projects.weather_place`) on the Home page. Setting it needs `project.edit`.

- The server asks [Open-Meteo](https://open-meteo.com), which needs no key: at most once per town every 30 minutes, cached in memory. If the service fails, the last forecast stays for up to 6 hours, then the API answers 502 and only that card shows an error.
- The free plan is for non-commercial use, up to 10,000 calls a day **per network address**. Cloud hosts share outgoing addresses, so the limit can be reached by others ("Daily API request limit exceeded"). Their paid plan has its own quota.
- Town names only match in the language the search is asked in, so the typed script (Hebrew, Arabic, Cyrillic or other) decides it.

## Events

An event project is about one event. `modules/events` serves it under `/projects/:key/event`, and `EVENT_META` in `shared/src/events.ts` holds what each type (shared meal, gathering, glamping, camping, hike) starts with.

- **Creating.** `createProject` adds the calendar event, the details, the lists and the tasks in its own transaction (`events/create.ts`). A task's due date is the event day plus its `event_offset`, or today if that has passed. An all-day event follows its own dates; one with hours follows the host's timezone.
- **Date.** The date lives on the calendar event, so it reaches everyone's calendar and feed. Every change goes through `saveEvent`, from the event page or the calendar, and `events/schedule.ts` then moves the open tasks with one UPDATE: template tasks keep their distance, tasks dated by hand move by as many days as the event. Setting a due date or moving a card to another project clears `event_offset`.
- **Guests.** A trigger adds every new member except AI workers to `event_guests`. Members answer for themselves (`PUT /rsvp`). `guests.manage` records people without an account by name, as coming or not. There are no guest links.
- **Who brings what.** `PUT` and `DELETE /lists/:listId/items/:itemId/claim` need only membership for your own claim, and `guests.manage` for anyone else's. `item_id` is the primary key of `item_claims`, so two people can't get the same item. Answering "Can't" frees what that guest was bringing. Claims are sent over the live lists stream.
- **Roles.** Host, Co-host and Guest. A guest comments and finishes tasks assigned to them.

## Plans, modules and the Shop

`shared/src/modules.ts` is the catalog: the six modules you can start (software, personal, household, skill, startup, event), the four shown as Coming soon (renovation, job search, trip, fitness), and the plans.

| Plan     | Modules                                          | Chat bots       | New projects a year |
| -------- | ------------------------------------------------ | --------------- | ------------------- |
| Free     | Software, Personal, Event (one active at a time) | No              | 3                   |
| Personal | Software, Personal, Household, Skill, Event      | Households only | 150                 |
| Pro      | All                                              | Every project   | 350                 |

`modules/shop`:

- `GET /shop` returns the current plan, the year's usage and the projects left in packs, summed per module.
- `POST /shop/subscribe {tier}` starts a year; the same or a lower tier answers 409.
- `POST /shop/packs {module, projects}` buys 1–100 projects for one module. Both are free (`price_cents = 0`) until payments are added.

`createProject` checks the plan inside its transaction: it locks the user row, uses the plan's yearly allowance when the plan includes the module, and otherwise takes the oldest pack for the module. Without either it answers 402 with what to buy. Free also allows one active event: one that hasn't ended and isn't archived. It is checked when an event is created, restored or moved to a later date, and events from a pack don't count. Members never need a plan; only starting a project and the bot are gated.

## AI workers

`modules/agents` turns one of your connected apps (an OAuth grant) into an AI worker: a password-less `users` row owned by you, with `oauth_grants.agent_id` pointing at it. The connector resolves a token to `coalesce(agent_id, user_id)`, so the app then works as the worker, sees only the projects the worker was added to, and follows its role there.

- `GET`/`POST /me/agents`, `PATCH`/`DELETE /me/agents/:id` manage your workers. Renaming or moving a worker to another connection revokes the old one.
- `POST /projects/:key/members/agents {agentId, roleId}` adds your worker to a project, with `project.manage_members` and never as owner.
- Deleting a worker deletes its connection and unassigns its open tasks.

## AI planner

`modules/planner` plans a new idea with the user's own saved AI key (`lib/ai.ts`):

- **Claude** goes through the Anthropic SDK with structured output from the zod schema, `effort: medium` and server-side model fallbacks.
- **ChatGPT and Grok** use chat completions with a strict JSON schema.
- **Gemini** uses `generateContent` with a response schema.

Every answer is parsed with the shared zod schema, and errors become clear 400/429/502/504 messages.

- `POST /planner/questions` asks 3–6 clarifying questions.
- `POST /planner/plan` returns `{tasks, features, decisions}`. Tasks are small steps: a step goes to a human only when AI can't do it, and every human step says what, when and how. Steps are dated from the user's pace in Settings → AI → Motivation. Features (MVP or later) come only for modules that have feature cards. Decisions are the choices the person must make, each with 2–5 options.
- `POST /projects/:key/plan {tasks, features, decisions, agentId}` commits the picked items through `commitImport`: AI steps go to the chosen AI worker, with checklists; features become unassigned `feature` cards labelled MVP or Later; decisions become `discussion` cards for the person, with the options listed.
- `POST /projects/:key/plan/handoff {agentId, answers}` is the fallback when there's no working key: it creates one card, "Plan this project: steps, features and decisions", for the AI worker, with `handoffBrief()` as its description (the same rules, plus which MCP tools to use).
- Every provider failure is logged as `AI request failed` with the provider, status and message, never the key. Settings → AI → Save & test lists the models and then makes a minimal real request, so credit, model and quota problems show the provider's own message before the key is saved.

`planner/prompts.ts` holds the shared rules and one prompt per module.

## Calendar

`modules/calendar` combines app events, synced Google and iCloud events, and task deadlines.

**Reading events.** `GET /calendar/events?from&to&projectKey?` runs two queries in parallel:

- **Events:** personal events, events of projects you're in, and synced events from calendars switched to Show.
- **Deadlines:** your open tasks, or every open task when `projectKey` is given.

Deadlines come back as all-day items. A deadline belongs to the assignee, or to the reporter while the task is unassigned.

**Very-important clashes.** `shared/src/calendar.ts` defines the overlap rule, and the client and server both use it:

- A deadline covers the whole day in its owner's timezone.
- A meeting covers `[start, end)`.
- Two spans clash when `a.start < b.end && b.start < a.end`.

The routes:

- `GET /calendar/conflicts` checks a date or range against the important events of up to 50 people, before a save.
  - It only looks at people who share a project with the caller.
  - Someone else's personal event is shown as "Very important event", with no title.
- `GET /calendar/conflicts/upcoming` lists clashes in the next 30 days for the caller's deadlines and events.

The client asks before saving a due date, an assignee or an event, then confirms with **Save anyway** or **Change it**. The Dashboard, the Calendar page and a household's Home show the upcoming clashes.

**Google sync.** It uses an OAuth web flow and calls the Calendar REST API over `fetch`.

- Connecting goes `/calendar/google/connect` → Google → `/calendar/google/callback`, with a state cookie against CSRF.
- It requests offline access, and stores the refresh token sealed.
- Very important = the Tomato color, or the private property `msrImportant`. Starring an event writes both back.

**iCloud sync.** It uses CalDAV (`tsdav`) with an app-specific password, and parses events with `ical.js`.

- Recurring events are expanded within the sync window. The occurrences are read-only.
- `PRIORITY:1` means very important.

**How syncing runs.**

- **Window:** 30 days back to 365 days ahead.
- **Triggers:** every 5 minutes in the background (`index.ts`), and again when a calendar opens if the last sync is more than 5 minutes old.
- **Storing:** one `unnest` upsert, then a prune of events that are gone from the source.
- **Edits:** an edit to a synced event is pushed back with `If-Match` on its etag. A 409 triggers a fresh sync.

**Appointments.** In a household, an event can be an appointment, with a place, a start time, a duration and up to five reminders (minutes before). Appointments can't be all-day. The bot notifier sends the reminders to Telegram and Discord.

**Feed.** `GET /calendar-feed/:token.ics` is public and rate-limited. It answers with a hand-written ICS file (escaping and line folding), so Apple, Google, Outlook and Android calendars can subscribe to it.

## Chat bots: Telegram and Discord

`modules/bots` is one engine with a small adapter per platform (`platforms.ts`: formatter, message length, bot name, link URL, send). Chats, linked accounts, link codes, the outbox and the notifier cursor are shared tables with a `platform` column, so one notifier claims every source once and fans out to both platforms. All ids are `text`: Discord snowflakes don't fit in a JS number.

- **Telegram** (`bots/telegram`) is on when `TELEGRAM_BOT_TOKEN` is set. At boot the server registers `APP_URL/telegram/webhook` with a secret derived from `ENCRYPTION_KEY`. Every update must carry it in `X-Telegram-Bot-Api-Secret-Token`, or the webhook answers 401. The answer goes back inside the webhook response, so a command costs no extra request. Messages are HTML.
- **Discord** (`bots/discord`) is on when `DISCORD_BOT_TOKEN` is set. At boot the server opens a Gateway WebSocket (`gateway.ts`, Node's global `WebSocket`) with the Guilds, Guild Messages, Direct Messages and Message Content intents: heartbeats with jitter, resume after a zombie connection or a reconnect request, re-identify after an invalid session, backoff up to 60 s, and a stop with a logged fix on fatal close codes (bad token, intent not enabled). Replies and notifications go through REST (`POST /channels/:id/messages`) as Markdown with embeds and mentions off, at most 2000 characters. In a server channel the bot reads every message once the channel is linked; elsewhere it answers only when mentioned, so unrelated channels stay quiet. The Gateway needs an always-on service.

**Linking.** Settings → Bots creates a 15-minute, single-use code per platform. Telegram returns a `t.me/<bot>?start=` link, or `?startgroup=` for a group. Discord returns the bot install link for a channel, or the bot's profile for a DM, and the person sends `start <code>` there. Adding a group or channel needs `project.edit`. The code links the sender's account to their MSR user (`bot_accounts`) and the chat to the project. A chat can follow several projects; `use KEY` switches the one commands go to.

**Commands.** `commands.ts` is a pure parser that also strips `@bot` and `<@id>` mentions. It has one grammar per language (English, Hebrew, Russian): `language.ts` detects the language from the script, ignoring task IDs, and the parser tries that grammar, then English. A message without words (`?`, `KEY-12?`) uses the chat's stored `language`. Every reply and notification line comes from `texts.ts`, in the chat's language. A message with a link becomes `add_link`: `parseSharedLink()` (`shared/src/sharedLink.ts`) takes the product name from the share text or the URL slug, and the item keeps the link. The server never fetches the page. `handlers.ts` runs each command as the sender, through the same guards and services as the HTTP routes, and builds every answer through the platform's formatter.

| Message                                               | Does                                                                    |
| ----------------------------------------------------- | ----------------------------------------------------------------------- |
| `apples, milk` · `add nails to hardware list`         | Adds to the chat's default list or a named one (households)             |
| `i bought apples and cheese`                          | Ticks matching items, exact first, then singular or plural (households) |
| `?` · `groceries?` · `open groceries list page`       | Lists or links the shopping lists (households)                          |
| `appointments?`                                       | The next 14 days of appointments (households)                           |
| `chores?` / `tasks?` · `mine?`                        | Open tasks by person, or the sender's                                   |
| `dana needs to wash the car tomorrow` · `i need to …` | Creates a task for that member, due in the sender's timezone            |
| `KEY-12?` · `done KEY-12`                             | Shows a task, or moves it to its first done status                      |
| `open project page` · `use KEY` · `help`              | A link, switching projects, the command list                            |

The bot works only while the project owner's plan includes it: Personal for households, Pro for every project. It checks that on every message and every notification run.

**Notifications.** `notifier.ts` runs every minute when either bot is on. It claims each source in one statement, so nothing is sent twice:

- task activity after a cursor that holds back the newest 5 seconds;
- the outbox, for shopping changes and new events;
- tasks that just became overdue;
- the 08:00 daily digest in the linking user's timezone;
- appointment reminders, sending only the closest due one.

Then it loads the target chats once and builds **one message per chat**, in that platform's format, capped at 30 lines and at the platform's message length (4096 for Telegram, 2000 for Discord). A chat gets only the kinds it picked. A private chat skips its own user's actions, and with "only my tasks" it gets task updates only for tasks assigned to or added by its user. A chat that is gone (Telegram 403, Discord 403 or 404) is unlinked, an upgraded Telegram group is followed to its new id, and a Discord rate limit is retried once.

## Import, export and migration

`modules/importer` handles spreadsheets with `exceljs`:

- **Template:** `GET /import/template?format=csv|xlsx`. The Excel version has dropdowns and an Instructions sheet.
- **Export:** `GET /projects/:key/tasks/export` uses the List filters and streams batches of 1,000.
- **Import:** `POST /projects/:key/tasks/import` (multipart, `mode=preview|commit`) recognizes the column names of our template and of the CSV exports of ClickUp, Jira, Asana, Trello and Linear.

`modules/migrations` reads from the other tools' APIs:

- **Tools:** ClickUp, Jira Cloud (only `*.atlassian.net` hosts), Trello, Asana, Linear and GitHub Issues, each with its own adapter.
- **Jobs:** each import runs as an in-memory job that the client polls.
- **Credentials:** they stay in memory for the job's lifetime and are never stored. A job that is cut off by a restart has to be started again.

File imports and migrations both write through `commitImport()`:

- one transaction
- one block of task numbers
- bulk inserts for tasks, labels, comments and checklists
- one counter refresh

## Secrets

`lib/secretBox.ts` seals values with AES-256-GCM under `ENCRYPTION_KEY`, in the format `v1.iv.tag.ciphertext`. It is used for:

- 2FA secrets
- AI provider keys (Claude, ChatGPT, Gemini and Grok)
- calendar credentials
- feed tokens

Each AI key is tested with the provider's cheapest read-only call before it is saved. The API returns only its last 4 characters.

In production the server won't start without `ENCRYPTION_KEY`. The key must never change: anything sealed with an old key can't be read.

## Mail

Mail goes out through the first configured transport:

1. **Resend** (`RESEND_API_KEY`): an HTTPS `POST` to `api.resend.com/emails`. This is the production choice, because Render's free plan blocks outbound SMTP ports. `MAIL_FROM` must use the domain verified in Resend.
2. **SMTP** (`SMTP_URL`) through `nodemailer`.
3. Neither (dev and test only): an in-memory **dev mailbox** exposed at `GET /api/dev/mailbox?to=`, which the e2e tests use. In production without a transport, links are written to the log.

A failed send never undoes the action that triggered it: registration and email changes log the error and the user can resend from the banner. `POST /auth/resend-verification` itself answers `502` so the user sees that it failed. Verification links can be opened more than once, so a mail scanner that opens the link first doesn't leave the user with an "invalid link" error.

## Demo data

`modules/demo` builds a realistic dataset from a seeded PRNG, so the same seed always produces the same data. Each table gets one bulk `INSERT … SELECT FROM unnest(…)`, counters are filled by a single aggregate `UPDATE`, and everything runs in one transaction.

Demo rows are tagged with `projects.is_demo` and `users.demo_owner_id`. **Remove** deletes only the caller's demo set. **View as** creates a session for one of the caller's own demo teammates; the session records `impersonator_id` so the user can switch back. The whole module is off when `ENABLE_DEMO_DATA=false`.

| Size  | Contents                                                                                                 | Time   |
| ----- | -------------------------------------------------------------------------------------------------------- | ------ |
| Small | 3 projects (one owned by a demo teammate and shared with you) plus an archived legacy project, ~80 tasks | ~0.3 s |
| Large | 8 projects × 250 tasks, one archived                                                                     | ~1.1 s |

Every project gets a custom **QA** role, labels, subtasks, checklists, threaded comments, relations, bundled sample attachments (copied from `modules/demo/assets` into storage) and activity backdated across 60 days.

Routes (all under `requireAuth`, rate limited): `GET /demo`, `POST /demo {size, seed?}` (replaces the current set), `DELETE /demo`, `POST /demo/impersonate/:userId` and `POST /demo/impersonate/stop`. Managing demo data is blocked while impersonating. `GET /config` reports whether the module is on, so the client hides the Settings tab when it is off.

`pnpm db:seed` (`seedCli.ts`) creates `demo@msr.local` / `demo-password` and generates a Small set with seed 42.

## API reference

All routes are under `/api`, take and return JSON, and validate input with the shared zod schemas. Every route after `/auth` requires a session.

| Area                | Routes                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Health & config     | `GET /health`, `GET /config`                                                                                                                                                                                                                                                                                                                                               |
| Auth                | `POST /auth/register`, `/auth/login`, `/auth/login/2fa`, `/auth/logout`, `/auth/verify-email`, `/auth/resend-verification`, `/auth/forgot-password`, `/auth/reset-password`; `GET /auth/me`; `GET /auth/invites/:token` (public preview)                                                                                                                                   |
| 2FA & AI keys       | `GET /me/2fa`, `POST /me/2fa/setup`, `/enable`, `/recovery-codes`, `/disable`; `GET /me/ai-keys`, `PUT`/`DELETE /me/ai-keys/:provider`                                                                                                                                                                                                                                     |
| Connector           | `GET /connector/request?request=`, `POST /connector/authorize`; `GET /me/connections`, `DELETE /me/connections/:id`. Outside `/api`: `/.well-known/oauth-*`, `POST /oauth/register`, `GET /oauth/authorize`, `POST /oauth/token`, `POST /oauth/revoke`, `POST /mcp`                                                                                                        |
| Invites             | `GET`/`POST /invites`, `DELETE /invites/:id`, `POST /invites/:token/accept`; `GET`/`POST /projects/:key/invites`                                                                                                                                                                                                                                                           |
| Import & migration  | `GET /import/template`, `GET /projects/:key/tasks/export`, `POST /projects/:key/tasks/import`; `POST /migrations/:tool/sources`, `POST /migrations/:tool/jobs`, `GET`/`DELETE /migrations/jobs/:id`, `POST /migrations/jobs/:id/commit`                                                                                                                                    |
| Calendar            | `GET`/`POST /calendar/events`, `PATCH`/`DELETE /calendar/events/:id`, `GET /calendar/conflicts`, `/conflicts/upcoming`; `GET /calendar/connections`, `PATCH`/`DELETE …/connections/:id`, `POST …/connections/:id/sync`; `POST /calendar/feed`; `GET /calendar/google/connect`, `/google/callback`; `POST /calendar/icloud/connect`; public `GET /calendar-feed/:token.ics` |
| Shop & plans        | `GET /shop`, `POST /shop/subscribe`, `POST /shop/packs`                                                                                                                                                                                                                                                                                                                    |
| AI workers          | `GET`/`POST /me/agents`, `PATCH`/`DELETE /me/agents/:id`, `POST /projects/:key/members/agents`                                                                                                                                                                                                                                                                             |
| AI planner          | `POST /planner/questions`, `POST /planner/plan`, `POST /projects/:key/plan`, `POST /projects/:key/plan/handoff`                                                                                                                                                                                                                                                            |
| Chat bots           | `GET /projects/:key/bots`, `POST …/bots/link` (`platform`, `target`), `PATCH`/`DELETE …/bots/chats/:platform/:chatId`, `DELETE /me/bots/:platform`. Outside `/api`: `POST /telegram/webhook`                                                                                                                                                                               |
| Shopping lists      | `GET`/`POST /projects/:key/lists`, `GET …/lists/live` (event stream), `PATCH`/`DELETE …/lists/:listId`, `POST …/lists/:listId/items`, `PATCH`/`DELETE …/items/:itemId`, `POST …/lists/:listId/clear-checked`                                                                                                                                                               |
| Weather             | `GET /projects/:key/weather`, `GET …/weather/towns?q=`, `PUT …/weather/place` (households only)                                                                                                                                                                                                                                                                            |
| Household places    | `GET`/`POST /projects/:key/places`, `PATCH`/`DELETE …/places/:placeId` (households only; writes need `lists.edit`)                                                                                                                                                                                                                                                         |
| Me                  | `PATCH /me` (name, preferences), `PUT /me/password`, `PUT /me/email`, `DELETE /me/avatar` (uploads are off for now), `GET /users/:id/avatar`, `GET /me/tasks`                                                                                                                                                                                                              |
| Projects            | `GET`/`POST /projects`, `GET /projects/key-available`, `GET`/`PATCH`/`DELETE /projects/:key` (`PATCH` also sets `aiInstructions`), `POST /projects/:key/archive`, `/restore`, `PUT /projects/:key/favorite`, `PUT /projects/:key/main` (households only)                                                                                                                   |
| Workflow & labels   | `POST /projects/:key/statuses`, `PATCH`/`DELETE …/statuses/:id` (delete takes a target status); same shape for `…/labels` and `…/card-types`                                                                                                                                                                                                                               |
| Roles & members     | `GET`/`POST /projects/:key/roles`, `PATCH`/`DELETE …/roles/:id` (delete takes a replacement role); `GET`/`POST /projects/:key/members`, `PATCH`/`DELETE …/members/:userId`                                                                                                                                                                                                 |
| Project tasks       | `GET`/`POST /projects/:key/tasks`, `PATCH …/tasks/bulk` (status, priority, severity, assignee, labels, due date, type or card type), `POST …/tasks/bulk-move`, `POST …/tasks/bulk-delete`, `GET …/board`, `GET …/overview`, `GET …/activity`, `GET …/conclusions`                                                                                                          |
| Tasks               | `GET /tasks/by-identifier/:identifier`; `GET`/`PATCH`/`DELETE /tasks/:id`; `POST /tasks/:id/duplicate`, `/reopen`, `/move`; `GET /tasks/:id/activity`, `/subtasks`                                                                                                                                                                                                         |
| Collaboration       | `GET`/`POST /tasks/:id/comments`, `PATCH`/`DELETE /comments/:id`; `GET`/`POST /tasks/:id/checklist`, `PATCH`/`DELETE /checklist/:id`; `GET`/`POST /tasks/:id/relations`, `DELETE /relations/:id`                                                                                                                                                                           |
| Files               | `POST /attachments` (pending), `GET`/`POST /tasks/:id/attachments`, `GET /tasks/:id/attachments/download?ids=` (one file, or an uncompressed zip streamed file by file), `GET`/`DELETE /attachments/:id`, `GET /files/:id` (signed)                                                                                                                                        |
| Insights & search   | `GET /dashboard`, `GET /search?q=`                                                                                                                                                                                                                                                                                                                                         |
| Demo (when enabled) | `GET`/`POST`/`DELETE /demo`, `POST /demo/impersonate/:userId`, `POST /demo/impersonate/stop`                                                                                                                                                                                                                                                                               |
| Dev only            | `GET /dev/mailbox?to=` (no SMTP and not production)                                                                                                                                                                                                                                                                                                                        |

## Security summary

| Threat                           | Mitigation                                                                                                                                                                                                                                                                                                                        |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bot spoofing                     | The Telegram webhook needs a secret derived from `ENCRYPTION_KEY`, compared in constant time; Discord messages arrive only over the bot's own authenticated Gateway. Single-use 15-minute link codes per platform, stored hashed. Linking a group or channel needs `project.edit`. Commands run with the sender's own permissions |
| Connector abuse                  | OAuth 2.1 with PKCE (S256) only. Single-use 5-minute codes. Hashed, rotating tokens. A consent page that names the app and its host. Redirect URIs limited to https or localhost. Write tools only with the `write` scope, and no deletes                                                                                         |
| Credential theft                 | argon2id passwords. Hashed session and email tokens. httpOnly `__Host-` cookie. Rolling expiry. Revocation on password change or reset                                                                                                                                                                                            |
| CSRF                             | `SameSite=Lax`, plus an `Origin` check on every mutating request                                                                                                                                                                                                                                                                  |
| Account enumeration and guessing | Generic login errors. Forgot-password always returns 200. A dummy argon2 hash keeps login timing the same for unknown and demo users. Rate limits                                                                                                                                                                                 |
| Broken access control            | One loader per entity returns the caller's permission mask. Non-members get 404. Per-field task checks. Escalation guard on roles. Table-driven tests for both 404s and permissions                                                                                                                                               |
| Injection                        | Parameterized SQL only. Sort keys are whitelisted. `LIKE` input is escaped                                                                                                                                                                                                                                                        |
| XSS                              | Content is markdown rendered by Tiptap's schema, so scripts, raw HTML, event handlers and `javascript:` links are dropped. Image sources are limited to relative, http(s), blob and raster data URLs. CSP `script-src 'self'`                                                                                                     |
| Fetching an image by URL         | `lib/fetchImage.ts` allows only https on port 443, checks the address the socket connects to against private, loopback and link-local ranges, follows no redirects, and stops at 10 seconds or the upload size limit. The type is checked by magic bytes, and each user has an hourly limit                                       |
| Malicious uploads                | Type checked by magic bytes against an allowlist (no SVG or HTML). Files get random keys, are served with `nosniff`, and non-images download as attachments. Size and count limits                                                                                                                                                |
| Open redirect                    | The client only follows same-origin `?next=` paths                                                                                                                                                                                                                                                                                |
| Denial of service                | Body, upload and query-length limits. Pagination caps. Rate limits on auth and demo routes. zod kept at 4.6.7 or later (memory advisory GHSA-mrhx-c7xc-m3w5)                                                                                                                                                                      |
| Stale or poisoned caches         | The service worker never caches `/api`. Only hashed `/assets` are cached long-term, and `sw.js` is `no-cache`                                                                                                                                                                                                                     |

## Config

| Variable                                   | Purpose                                                                                                                                               |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL` / `TEST_DATABASE_URL`       | Postgres connections (tests use the second)                                                                                                           |
| `APP_URL`                                  | Public origin for email links and the Origin check. Falls back to Render's `RENDER_EXTERNAL_URL`, then `http://localhost:5173`                        |
| `PORT`                                     | HTTP port (default 4000)                                                                                                                              |
| `UPLOAD_DIR`, `MAX_UPLOAD_MB`              | Attachment storage and size limit                                                                                                                     |
| `RESEND_API_KEY`, `SMTP_URL`, `MAIL_FROM`  | Outgoing mail (Resend first, then SMTP). Without either, mail is logged (and kept in the dev mailbox outside production). Blank values count as unset |
| `ENABLE_DEMO_DATA`                         | Turns the demo-data module on or off (default on)                                                                                                     |
| `ENCRYPTION_KEY`                           | 32 random bytes, base64 (`openssl rand -base64 32`). Seals 2FA secrets, AI keys and calendar credentials. Required in production; never change it     |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google Calendar OAuth web client. Without them the "Connect Google Calendar" button is hidden                                                         |
| `TELEGRAM_BOT_TOKEN`                       | The bot's token from @BotFather. Turns on the Telegram bot, its webhook and the notifier                                                              |
| `DISCORD_BOT_TOKEN`                        | The bot's token from the Discord Developer Portal. Turns on the Discord bot, its Gateway connection and the notifier                                  |
| `CLIENT_DIST`                              | When set, Express serves the built SPA from this path                                                                                                 |

## Testing

| Suite  | Command                       | What it covers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------ | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Server | `pnpm --filter ./server test` | Vitest and supertest against the real `msr_test` database. Migrations run once in `globalSetup`, and tables are truncated between files. Table-driven 404 tests for non-members on every project and task route. A permission-matrix test for every flag. Escalation and owner invariants, counters against recounts, workflows and remapping, move and aliases, uploads (spoofed types, SVG, size), demo determinism and isolation, static caching, and config fallbacks. Also: Resend mail, 2FA login and recovery codes, AI key checks (mocked providers), invites, CSV/XLSX round trips, the six migration adapters (recorded samples), calendar CRUD, clashes, ICS feed and Google/iCloud sync (mocked), household roles, recurrence exactly-once, shopping list permissions, project emblem validation, and the connector: discovery, PKCE code flow, refresh rotation, revocation, scopes and tool permissions. Plans, packs and their limits under parallel creates; AI workers; the planner with mocked providers; appointments; the bot parser, every Telegram command through the webhook, the notifier (each kind, only-my-tasks, digest, overdue, reminders, plan lapse, 403 and group upgrades), Discord linking, quiet unlinked channels, Markdown notifications to both platforms in one run, the 2000-character cap, rate-limit retry and lost channels, and the Gateway state machine with a fake WebSocket |
| Shared | `pnpm --filter ./shared test` | Permission logic, identifiers, branch slugs, the calendar overlap rule (time zones, all-day, touching edges), recurrence dates and rotation, the module catalog and plan rules, and duration wording                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Client | `pnpm --filter ./client test` | jsdom tests for the theme provider, the offline `ErrorState`, the API client's network errors, `safeNextPath`, and rich-text sanitization                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| E2E    | `pnpm e2e`                    | Playwright on Chromium. It recreates `msr_e2e`, builds the app and serves it on port 4300. There is one spec per MVP criterion (`e2e/01`–`10`), plus demo data, the Claude connector's sign-in and consent flow, the project flag builder, touch specs on five sizes (320, 375, 393 and 430 px phones and a 744 px iPad mini): installability, offline shell, no horizontal overflow, 44 px tap targets (52 px with Large), the tab bar and menu sheet, the + button following the hand setting, swipe to finish, dropping cards on board pills, the task action bar, plans and the Shop (`19-plans`), and axe on the touch shell. Desktop gets an axe WCAG 2 A/AA scan in all four themes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

The e2e specs locate elements by role and accessible name rather than test ids. A control that can't be found that way is usually an accessibility bug, and several were fixed that way. The suite runs fully parallel and has been checked repeatedly under CPU load for flakiness.

## Deployment

**Image.** The multi-stage `Dockerfile` installs with the frozen lockfile, builds `client` and `server` (tsup bundles `shared` in), and copies only production dependencies (`pnpm deploy --prod`) into a `node:22-slim` runtime. The server bundle lives at `/app/dist`, with migrations and demo assets beside it, and the built client at `/app/client` (`CLIENT_DIST`).

**Entrypoint.** `scripts/docker-entrypoint.sh` starts as root only long enough to create `UPLOAD_DIR` and hand it to the `node` user. That is needed because Render mounts disks root-owned. It then `setpriv`s to `node` before running the app. The container has a `HEALTHCHECK` on `/api/health`.

**Boot.** The server runs migrations under a Postgres advisory lock, so several instances can start at once safely. `trust proxy` is enabled so rate limits and `Secure` cookies work behind Render's proxy.

**Render.** `render.yaml` defines the web service (Starter, required for the disk), a 1 GB disk at `/var/data/uploads`, and a managed Postgres 16 database wired in via `fromDatabase`.

### Static files and the PWA

| Path                                                         | Cache-Control                         |
| ------------------------------------------------------------ | ------------------------------------- |
| `/assets/*` (content-hashed)                                 | `public, max-age=31536000, immutable` |
| `/assets/*` that no longer exists                            | 404, never the SPA shell              |
| Other root files (`sw.js`, manifest, icons, `theme-boot.js`) | `no-cache`                            |
| Any other non-API path                                       | `index.html`, `no-cache`              |

`vite-plugin-pwa` generates the manifest and a Workbox service worker:

- **Icons.** Icons, the apple-touch icon and light/dark iOS splash screens are generated at build time from `client/public/logo.svg` (`pwa-assets.config.ts`).
- **Precache.** The service worker precaches the app shell. Splash images are left out because iOS reads them only while installing.
- **Navigation.** Navigations fall back to `index.html`, except `/api/*`. API responses are never cached, so nothing private stays on a shared phone after logout.
- **Updates.** Registration is `prompt`: the client checks for a new worker hourly and whenever the app returns to the foreground, then shows a **Reload** toast.
- **Offline.** The client turns a failed `fetch` into `ApiError(0)`. `ErrorState` shows an offline screen that retries on the `online` event, and the app shell shows an offline banner.
