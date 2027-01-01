import { generateNKeysBetween } from 'fractional-indexing';
import {
  DEFAULT_STATUSES,
  HOUSEHOLD_STATUSES,
  LABEL_COLORS,
  WORKFLOWS,
  type ProjectKind,
} from '@msr/shared/enums';
import { cardTypesAllowed, MODULE_META, type PaidTier, type ProjectModule } from '@msr/shared/modules';
import { EVENT_META } from '@msr/shared/events';
import {
  DEFAULT_ROLE_PERMISSIONS,
  EVENT_ROLE_LABELS,
  EVENT_ROLE_PERMISSIONS,
  EVENT_ROLES,
  HOUSEHOLD_ROLE_LABELS,
  HOUSEHOLD_ROLE_PERMISSIONS,
  SYSTEM_ROLE_LABELS,
  SYSTEM_ROLES,
  type SystemRole,
} from '@msr/shared/permissions';
import type { Emblem } from '@msr/shared/emblem';
import type { CreateProjectInput, UpdateProjectInput } from '@msr/shared/schemas/project';
import type { CardType, ProjectDetail, ProjectSummary } from '@msr/shared/types';
import { query, queryOne, transaction, type Db } from '../../db/pool';
import { visibleTo } from '../cardTypes/visibility';
import { createProjectEvent } from '../events/create';
import { avatarUrl } from '../users/service';
import { listLabels } from '../labels/service';
import { listMembers } from '../members/service';
import { listRoles } from '../roles/service';
import { activeSubscription, assertEventFits, claimProjectSlot, recordCreation } from '../shop/service';
import { listShownStatuses } from '../statuses/service';
import { claimMainHousehold } from './mainHousehold';

export type ArchivedFilter = 'active' | 'archived' | 'all';

interface ExtrasRow {
  ai_start: string;
  ai_finish: string;
  owner_tier: PaidTier | null;
  card_types: CardType[];
}

interface SummaryRow {
  id: string;
  key: string;
  kind: ProjectKind;
  module: ProjectModule;
  name: string;
  description: string;
  color: string;
  icon: string;
  emblem: Emblem | null;
  live_url: string | null;
  repo_url: string | null;
  owner_id: string;
  archived_at: Date | null;
  is_demo: boolean;
  created_at: Date;
  updated_at: Date;
  is_favorite: boolean;
  is_main: boolean;
  role_name: string;
  permissions: number;
  total: number;
  completed: number;
  active: number;
  overdue: number;
  next_due: string | null;
  last_task_update: Date | null;
  member_count: number;
  members: { id: string; name: string; avatar_key: string | null }[] | null;
}

const SUMMARY_SQL = `
  SELECT p.id, p.key, p.kind, p.module, p.name, p.description, p.color, p.icon, p.emblem, p.live_url, p.repo_url, p.owner_id, p.archived_at, p.is_demo, p.created_at, p.updated_at,
         my.is_favorite, my.is_main, r.name AS role_name, r.permissions,
         st.total, st.completed, st.active, st.overdue, st.next_due, st.last_task_update, mc.member_count, mem.members
  FROM project_members my
  JOIN projects p ON p.id = my.project_id
  JOIN project_roles r ON r.id = my.role_id
  CROSS JOIN LATERAL (
    SELECT count(*)::int AS total,
           count(*) FILTER (WHERE s.category = 'done')::int AS completed,
           count(*) FILTER (WHERE s.category = 'in_progress')::int AS active,
           count(*) FILTER (WHERE s.category <> 'done' AND t.due_date < (now() AT TIME ZONE $2)::date)::int AS overdue,
           min(t.due_date) FILTER (WHERE s.category <> 'done' AND t.due_date >= (now() AT TIME ZONE $2)::date) AS next_due,
           max(t.updated_at) AS last_task_update
    FROM tasks t JOIN project_statuses s ON s.id = t.status_id
    WHERE t.project_id = p.id AND ${visibleTo('t', 'my.user_id')}
  ) st
  CROSS JOIN LATERAL (SELECT count(*)::int AS member_count FROM project_members WHERE project_id = p.id) mc
  CROSS JOIN LATERAL (
    SELECT json_agg(json_build_object('id', x.id, 'name', x.name, 'avatar_key', x.avatar_key) ORDER BY x.joined_at) AS members
    FROM (
      SELECT u.id, u.name, u.avatar_key, m.joined_at FROM project_members m JOIN users u ON u.id = m.user_id
      WHERE m.project_id = p.id ORDER BY m.joined_at LIMIT 5
    ) x
  ) mem
  WHERE my.user_id = $1`;

const LIST_PROJECTS = `${SUMMARY_SQL}
  AND CASE $3::text WHEN 'active' THEN p.archived_at IS NULL WHEN 'archived' THEN p.archived_at IS NOT NULL ELSE true END
  ORDER BY my.is_main DESC, p.kind = 'household' DESC, my.is_favorite DESC, coalesce(my.last_opened_at, my.joined_at) DESC, p.name`;
const PROJECT_SUMMARY = `${SUMMARY_SQL} AND p.id = $3`;
const TOUCH_OPENED = `
  UPDATE project_members SET last_opened_at = now()
  WHERE project_id = $1 AND user_id = $2 AND (last_opened_at IS NULL OR last_opened_at < now() - interval '1 minute')`;
const INSERT_PROJECT = `
  INSERT INTO projects (key, kind, module, name, description, color, icon, emblem, live_url, repo_url, owner_id)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`;
const INSERT_ROLES = `
  INSERT INTO project_roles (project_id, name, system_key, permissions, position)
  SELECT $1, name, system_key::system_role, permissions, position
  FROM unnest($2::text[], $3::text[], $4::int[], $5::int[]) AS r(name, system_key, permissions, position)
  RETURNING id, system_key`;
const INSERT_MEMBER =
  'INSERT INTO project_members (project_id, user_id, role_id, last_opened_at) VALUES ($1, $2, $3, now())';
const INSERT_STATUSES = `
  INSERT INTO project_statuses (project_id, workflow, name, color, category, position)
  SELECT $1, workflow::workflow, name, color, category::status_category, position
  FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[]) AS s(workflow, name, color, category, position)
  RETURNING id, workflow, category`;
const INSERT_LABELS = `
  INSERT INTO labels (project_id, name, color) SELECT $1, name, color FROM unnest($2::text[], $3::text[]) AS l(name, color)`;
const INSERT_LIST = 'INSERT INTO shopping_lists (project_id, name, position) VALUES ($1, $2, $3)';
const UPDATE_PROJECT = `
  WITH renamed AS (
    UPDATE calendar_events c SET title = $2, updated_at = now() FROM project_events e
    WHERE $2::text IS NOT NULL AND e.project_id = $1 AND c.id = e.calendar_event_id
  )
  UPDATE projects SET name = COALESCE($2, name), description = COALESCE($3, description), color = COALESCE($4, color),
         icon = COALESCE($5, icon), live_url = CASE WHEN $6 THEN $7 ELSE live_url END,
         repo_url = CASE WHEN $8 THEN $9 ELSE repo_url END, emblem = CASE WHEN $10 THEN $11 ELSE emblem END,
         ai_start = COALESCE($12, ai_start), ai_finish = COALESCE($13, ai_finish), updated_at = now()
  WHERE id = $1`;
const PROJECT_EXTRAS = `
  SELECT p.ai_start, p.ai_finish,
         (SELECT s.tier FROM (${activeSubscription('p.owner_id')}) s) AS owner_tier,
         COALESCE((SELECT json_agg(json_build_object('id', c.id, 'name', c.name, 'base', c.base, 'icon', c.icon,
                                                     'color', c.color, 'createRoleIds', c.create_role_ids,
                                                     'editRoleIds', c.edit_role_ids, 'viewRoleIds', c.view_role_ids)
                            ORDER BY lower(c.name))
                   FROM project_card_types c WHERE c.project_id = p.id), '[]') AS card_types
  FROM projects p WHERE p.id = $1`;
const SET_ARCHIVED =
  'UPDATE projects SET archived_at = CASE WHEN $2 THEN now() ELSE NULL END, updated_at = now() WHERE id = $1 RETURNING owner_id';
const PROJECT_FILE_KEYS =
  'SELECT a.storage_key FROM attachments a JOIN tasks t ON t.id = a.task_id WHERE t.project_id = $1 AND a.purged_at IS NULL';
const DELETE_PROJECT = 'DELETE FROM projects WHERE id = $1';
const SET_FAVORITE = 'UPDATE project_members SET is_favorite = $3 WHERE project_id = $1 AND user_id = $2';
const TAKEN_KEYS = 'SELECT key::text FROM projects WHERE key = ANY($1::citext[])';

const rolesOf = <K extends SystemRole>(
  keys: readonly K[],
  labels: Record<K, string>,
  permissions: Record<K, number>,
) => keys.map((key) => ({ key, name: labels[key], permissions: permissions[key] }));

const KIND_SETUP = {
  software: {
    roles: rolesOf(SYSTEM_ROLES, SYSTEM_ROLE_LABELS, DEFAULT_ROLE_PERMISSIONS),
    statuses: DEFAULT_STATUSES,
  },
  household: {
    roles: rolesOf(SYSTEM_ROLES, HOUSEHOLD_ROLE_LABELS, HOUSEHOLD_ROLE_PERMISSIONS),
    statuses: HOUSEHOLD_STATUSES,
  },
  event: {
    roles: rolesOf(EVENT_ROLES, EVENT_ROLE_LABELS, EVENT_ROLE_PERMISSIONS),
    statuses: HOUSEHOLD_STATUSES,
  },
};
const FIRST_POSITION = 'a0';

const toSummary = (row: SummaryRow, userId: string): ProjectSummary => ({
  id: row.id,
  key: row.key,
  kind: row.kind,
  module: row.module,
  name: row.name,
  description: row.description,
  color: row.color,
  icon: row.icon,
  emblem: row.emblem,
  liveUrl: row.live_url,
  repoUrl: row.repo_url,
  isFavorite: row.is_favorite,
  isMain: row.is_main,
  isArchived: row.archived_at !== null,
  isDemo: row.is_demo,
  isOwner: row.owner_id === userId,
  roleName: row.role_name,
  permissions: row.permissions,
  stats: {
    total: row.total,
    completed: row.completed,
    active: row.active,
    overdue: row.overdue,
    progress: row.total ? Math.round((row.completed * 100) / row.total) : 0,
  },
  members: (row.members ?? []).map((member) => ({
    id: member.id,
    name: member.name,
    avatarUrl: avatarUrl(member.id, member.avatar_key),
  })),
  memberCount: row.member_count,
  nextDueDate: row.next_due,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
  lastActivityAt: (row.last_task_update && row.last_task_update > row.updated_at
    ? row.last_task_update
    : row.updated_at
  ).toISOString(),
});

export const listProjects = (userId: string, timezone: string, archived: ArchivedFilter) =>
  query<SummaryRow>(LIST_PROJECTS, [userId, timezone, archived]).then((rows) =>
    rows.map((row) => toSummary(row, userId)),
  );

export const getProjectSummary = (projectId: string, userId: string, timezone: string, db?: Db) =>
  queryOne<SummaryRow>(PROJECT_SUMMARY, [userId, timezone, projectId], db).then((row) =>
    toSummary(row!, userId),
  );

export const getProjectDetail = async (
  projectId: string,
  userId: string,
  timezone: string,
): Promise<ProjectDetail> => {
  const [summary, statuses, labels, roles, memberList, extras] = await Promise.all([
    getProjectSummary(projectId, userId, timezone),
    listShownStatuses(projectId),
    listLabels(projectId),
    listRoles(projectId),
    listMembers(projectId),
    queryOne<ExtrasRow>(PROJECT_EXTRAS, [projectId]),
    query(TOUCH_OPENED, [projectId, userId]),
  ]);
  return {
    ...summary,
    statuses,
    labels,
    roles,
    memberList,
    aiInstructions: { start: extras!.ai_start, finish: extras!.ai_finish },
    cardTypes: extras!.card_types,
    cardTypesAllowed: cardTypesAllowed(extras!.owner_tier ?? 'free', summary.module),
  };
};

export const createProject = (input: CreateProjectInput, ownerId: string, timezone: string) =>
  transaction(async (db) => {
    const { kind } = MODULE_META[input.module];
    const labels = input.event ? EVENT_META[input.event.type].labels : MODULE_META[input.module].labels;
    const setup = KIND_SETUP[kind];
    const packId = await claimProjectSlot(ownerId, input.module, db);
    const project = await queryOne<{ id: string }>(
      INSERT_PROJECT,
      [
        input.key,
        kind,
        input.module,
        input.name,
        input.description,
        input.color,
        input.icon,
        input.emblem ?? null,
        input.liveUrl ?? null,
        input.repoUrl ?? null,
        ownerId,
      ],
      db,
    );
    await recordCreation(ownerId, project!.id, packId, db);
    const roles = await query<{ id: string; system_key: string }>(
      INSERT_ROLES,
      [
        project!.id,
        setup.roles.map((role) => role.name),
        setup.roles.map((role) => role.key),
        setup.roles.map((role) => role.permissions),
        setup.roles.map((_, index) => index),
      ],
      db,
    );
    await query(
      INSERT_MEMBER,
      [project!.id, ownerId, roles.find((role) => role.system_key === 'owner')!.id],
      db,
    );
    if (kind === 'household') await claimMainHousehold(db, project!.id, ownerId);
    const statuses = WORKFLOWS.flatMap((workflow) => {
      const positions = generateNKeysBetween(null, null, setup.statuses[workflow].length);
      return setup.statuses[workflow].map((status, index) => ({
        ...status,
        workflow,
        position: positions[index]!,
      }));
    });
    const created = await query<{ id: string; workflow: string; category: string }>(
      INSERT_STATUSES,
      [
        project!.id,
        statuses.map((status) => status.workflow),
        statuses.map((status) => status.name),
        statuses.map((status) => status.color),
        statuses.map((status) => status.category),
        statuses.map((status) => status.position),
      ],
      db,
    );
    if (labels.length)
      await query(
        INSERT_LABELS,
        [project!.id, labels, labels.map((_, index) => LABEL_COLORS[index % LABEL_COLORS.length]!)],
        db,
      );
    if (kind === 'household') await query(INSERT_LIST, [project!.id, 'Groceries', FIRST_POSITION], db);
    if (input.event)
      await createProjectEvent(
        db,
        {
          projectId: project!.id,
          hostId: ownerId,
          name: input.name,
          timezone,
          statusId: created.find((status) => status.workflow === 'task' && status.category === 'todo')!.id,
        },
        input.event,
      );
    return project!.id;
  });

export const updateProject = (projectId: string, input: UpdateProjectInput) =>
  query(UPDATE_PROJECT, [
    projectId,
    input.name ?? null,
    input.description ?? null,
    input.color ?? null,
    input.icon ?? null,
    input.liveUrl !== undefined,
    input.liveUrl ?? null,
    input.repoUrl !== undefined,
    input.repoUrl ?? null,
    input.emblem !== undefined,
    input.emblem ?? null,
    input.aiInstructions?.start ?? null,
    input.aiInstructions?.finish ?? null,
  ]);

export const setArchived = (projectId: string, archived: boolean) =>
  transaction(async (db) => {
    const project = await queryOne<{ owner_id: string }>(SET_ARCHIVED, [projectId, archived], db);
    if (!archived) await assertEventFits(project!.owner_id, projectId, db);
  });

export const deleteProject = (projectId: string) =>
  transaction(async (db) => {
    const files = await query<{ storage_key: string }>(PROJECT_FILE_KEYS, [projectId], db);
    await query(DELETE_PROJECT, [projectId], db);
    return files.map((file) => file.storage_key);
  });

export const setFavorite = (projectId: string, userId: string, favorite: boolean) =>
  query(SET_FAVORITE, [projectId, userId, favorite]);

export const keyAvailability = async (key: string) => {
  const candidates = [
    key,
    ...Array.from({ length: 98 }, (_, index) => `${key.slice(0, 6 - String(index + 2).length)}${index + 2}`),
  ];
  const taken = new Set(
    (await query<{ key: string }>(TAKEN_KEYS, [candidates])).map((row) => row.key.toUpperCase()),
  );
  return {
    key,
    available: !taken.has(key),
    suggestion: taken.has(key) ? (candidates.find((candidate) => !taken.has(candidate)) ?? null) : null,
  };
};
