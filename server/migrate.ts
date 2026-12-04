import fs from 'fs';
import path from 'path';
import { Client } from 'pg';

function resolvePostgresConnectionString(): string | null {
  const candidates = [
    process.env.ADVENT_POSTGRES_URL_NON_POOLING,
    process.env.ADVENT_POSTGRES_URL,
    process.env.ADVENT_POSTGRES_PRISMA_URL,
    process.env.POSTGRES_URL_NON_POOLING,
    process.env.POSTGRES_URL,
    process.env.POSTGRES_PRISMA_URL,
    process.env.SUPABASE_DB_URL,
    process.env.DATABASE_URL,
  ];
  for (const c of candidates) {
    if (c && c.trim().length > 0) {
      return c.trim();
    }
  }
  const host = (process.env.ADVENT_POSTGRES_POOLER_HOST || process.env.ADVENT_POSTGRES_HOST || '').trim();
  const password = (process.env.ADVENT_POSTGRES_PASSWORD || '').trim();
  const user = (process.env.ADVENT_POSTGRES_USER || 'postgres').trim();
  const database = (process.env.ADVENT_POSTGRES_DATABASE || 'postgres').trim();
  if (host && password) {
    return `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:5432/${encodeURIComponent(database)}?sslmode=require`;
  }
  return null;
}

export async function ensureSupabaseSchemaMigrated(): Promise<void> {
  const connStr = resolvePostgresConnectionString();
  if (!connStr) return;

  const client = new Client({
    connectionString: connStr,
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 4000,
  });

  try {
    await client.connect();

    const check = await client.query<{
      calendars_tbl: string | null;
      calendar_view: string | null;
      invitations_tbl: string | null;
      members_tbl: string | null;
      activity_tbl: string | null;
      calendar_settings_tbl: string | null;
      global_appearance_tbl: string | null;
      global_appearance_hist_tbl: string | null;
      max_uses_nullable: string | null;
      accept_atomic_fn: string | null;
      memory_walls_tbl: string | null;
      memory_wall_entries_tbl: string | null;
      memory_wall_members_tbl: string | null;
      calendar_owner_user_col: string | null;
      day_variants_col: string | null;
      accept_fn_def: string | null;
    }>(`
      SELECT
        to_regclass('public.calendars')::text AS calendars_tbl,
        to_regclass('public.public_calendar_view')::text AS calendar_view,
        to_regclass('public.family_invitations')::text AS invitations_tbl,
        to_regclass('public.calendar_members')::text AS members_tbl,
        to_regclass('public.activity_logs')::text AS activity_tbl,
        to_regclass('public.calendar_settings')::text AS calendar_settings_tbl,
        to_regclass('public.global_appearance_settings')::text AS global_appearance_tbl,
        to_regclass('public.global_appearance_history')::text AS global_appearance_hist_tbl,
        (
          SELECT c.is_nullable
          FROM information_schema.columns c
          WHERE c.table_schema = 'public'
            AND c.table_name = 'family_invitations'
            AND c.column_name = 'max_uses'
        ) AS max_uses_nullable,
        to_regprocedure('public.accept_family_invitation_atomic(text,uuid,text,text,text)')::text AS accept_atomic_fn,
        to_regclass('public.memory_walls')::text AS memory_walls_tbl,
        to_regclass('public.memory_wall_entries')::text AS memory_wall_entries_tbl,
        to_regclass('public.memory_wall_members')::text AS memory_wall_members_tbl,
        (
          SELECT c.column_name
          FROM information_schema.columns c
          WHERE c.table_schema = 'public'
            AND c.table_name = 'calendars'
            AND c.column_name = 'owner_user_id'
        ) AS calendar_owner_user_col,
        (
          SELECT c.column_name
          FROM information_schema.columns c
          WHERE c.table_schema = 'public'
            AND c.table_name = 'calendar_days'
            AND c.column_name = 'image_variants'
        ) AS day_variants_col,
        (
          SELECT pg_get_functiondef(p.oid)
          FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public'
            AND p.proname = 'accept_family_invitation_atomic'
          LIMIT 1
        ) AS accept_fn_def
    `);

    const row = check.rows[0];
    if (!row?.calendars_tbl || !row?.calendar_view) {
      const m004 = path.resolve(
        process.cwd(),
        'supabase',
        'migrations',
        '004_complete_schema_and_sync.sql'
      );
      if (fs.existsSync(m004)) {
        const sql = fs.readFileSync(m004, 'utf8');
        await client.query(sql);
      }
    }

    if (!row?.invitations_tbl || !row?.members_tbl || !row?.activity_tbl) {
      const m005 = path.resolve(
        process.cwd(),
        'supabase',
        'migrations',
        '005_auth_invitations_rbac.sql'
      );
      if (fs.existsSync(m005)) {
        const sql = fs.readFileSync(m005, 'utf8');
        await client.query(sql);
        await client.query(`NOTIFY pgrst, 'reload schema';`);
        console.log('Supabase auth, invitations & RBAC migration (005) applied.');
      }
    }

    if (!row?.calendar_settings_tbl) {
      const m006 = path.resolve(
        process.cwd(),
        'supabase',
        'migrations',
        '006_themes_and_backgrounds.sql'
      );
      if (fs.existsSync(m006)) {
        const sql = fs.readFileSync(m006, 'utf8');
        await client.query(sql);
        await client.query(`NOTIFY pgrst, 'reload schema';`);
        console.log('Supabase themes & backgrounds migration (006) applied.');
      }
    }

    if (!row?.day_variants_col) {
      const m006Variants = path.resolve(
        process.cwd(),
        'supabase',
        'migrations',
        '006_responsive_images_and_variants.sql'
      );
      if (fs.existsSync(m006Variants)) {
        const sql = fs.readFileSync(m006Variants, 'utf8');
        await client.query(sql);
        await client.query(`NOTIFY pgrst, 'reload schema';`);
        console.log('Supabase responsive image variants migration (006) applied.');
      }
    }

    if (!row?.global_appearance_tbl || !row?.global_appearance_hist_tbl) {
      const m007 = path.resolve(
        process.cwd(),
        'supabase',
        'migrations',
        '007_global_appearance_studio.sql'
      );
      if (fs.existsSync(m007)) {
        const sql = fs.readFileSync(m007, 'utf8');
        await client.query(sql);
        await client.query(`NOTIFY pgrst, 'reload schema';`);
        console.log('Supabase global appearance studio migration (007) applied.');
      }
    }

    if (row?.max_uses_nullable !== 'YES' || !row?.accept_atomic_fn) {
      const m008 = path.resolve(
        process.cwd(),
        'supabase',
        'migrations',
        '008_unlimited_invites_and_atomic_accept.sql'
      );
      if (fs.existsSync(m008)) {
        const sql = fs.readFileSync(m008, 'utf8');
        await client.query(sql);
        await client.query(`NOTIFY pgrst, 'reload schema';`);
        console.log('Supabase unlimited invitations & atomic accept migration (008) applied.');
      }
    }

    if (
      !row?.memory_walls_tbl ||
      !row?.memory_wall_entries_tbl ||
      !row?.memory_wall_members_tbl ||
      !row?.calendar_owner_user_col
    ) {
      const m009 = path.resolve(
        process.cwd(),
        'supabase',
        'migrations',
        '009_multi_tenant_workspaces_and_memory_walls.sql'
      );
      if (fs.existsSync(m009)) {
        const sql = fs.readFileSync(m009, 'utf8');
        await client.query(sql);
        await client.query(`NOTIFY pgrst, 'reload schema';`);
        console.log('Supabase multi-tenant workspaces & memory walls migration (009) applied.');
      }
    }

    if (!row?.accept_fn_def || !row.accept_fn_def.includes('invited_role')) {
      const m010 = path.resolve(
        process.cwd(),
        'supabase',
        'migrations',
        '010_audit_rpc_and_storage_fixes.sql'
      );
      if (fs.existsSync(m010)) {
        const sql = fs.readFileSync(m010, 'utf8');
        await client.query(sql);
        await client.query(`NOTIFY pgrst, 'reload schema';`);
        console.log('Supabase audit RPC & storage migration (010) applied.');
      }
    }

    // Migration 011: Non-destructive backfill & preservation of legacy calendars, settings, zero-day grids & invites
    const legacyCheck = await client.query<{
      missing_settings_cnt: string;
      missing_days_cals_cnt: string;
      unmigrated_invites_cnt: string;
    }>(`
      SELECT
        (
          SELECT CASE
            WHEN to_regclass('public.calendars') IS NULL OR to_regclass('public.calendar_settings') IS NULL THEN '0'
            ELSE (
              SELECT COUNT(*)::text
              FROM public.calendars c
              WHERE NOT EXISTS (
                SELECT 1 FROM public.calendar_settings cs WHERE cs.calendar_id = c.id
              )
            )
          END
        ) AS missing_settings_cnt,
        (
          SELECT CASE
            WHEN to_regclass('public.calendars') IS NULL OR to_regclass('public.calendar_days') IS NULL THEN '0'
            ELSE (
              SELECT COUNT(*)::text
              FROM public.calendars c
              WHERE NOT EXISTS (
                SELECT 1 FROM public.calendar_days cd WHERE cd.calendar_id = c.id
              )
            )
          END
        ) AS missing_days_cals_cnt,
        (
          SELECT CASE
            WHEN to_regclass('public.invitation_links') IS NULL OR to_regclass('public.family_invitations') IS NULL THEN '0'
            ELSE (
              SELECT COUNT(*)::text
              FROM public.invitation_links il
              WHERE NOT EXISTS (
                SELECT 1 FROM public.family_invitations fi WHERE fi.token_hash = il.token_hash
              )
            )
          END
        ) AS unmigrated_invites_cnt
    `);
    const leg = legacyCheck.rows[0];
    if (
      Number(leg?.missing_settings_cnt || 0) > 0 ||
      Number(leg?.missing_days_cals_cnt || 0) > 0 ||
      Number(leg?.unmigrated_invites_cnt || 0) > 0
    ) {
      const m011 = path.resolve(
        process.cwd(),
        'supabase',
        'migrations',
        '011_preserve_legacy_calendars.sql'
      );
      if (fs.existsSync(m011)) {
        const sql = fs.readFileSync(m011, 'utf8');
        await client.query(sql);
        console.log('Supabase legacy calendar preservation migration (011) applied.');
      }
    }

    // Migration 012: Strict privacy RLS & revoke anon SELECT on public_calendar_view
    const privCheck = await client.query<{ anon_view_priv: boolean }>(`
      SELECT CASE
        WHEN to_regclass('public.public_calendar_view') IS NOT NULL
        THEN has_table_privilege('anon', 'public.public_calendar_view', 'SELECT')
        ELSE FALSE
      END AS anon_view_priv
    `);
    if (privCheck.rows[0]?.anon_view_priv) {
      const m012 = path.resolve(
        process.cwd(),
        'supabase',
        'migrations',
        '012_strict_privacy_rls_and_views.sql'
      );
      if (fs.existsSync(m012)) {
        const sql = fs.readFileSync(m012, 'utf8');
        await client.query(sql);
        console.log('Supabase strict privacy RLS migration (012) applied.');
      }
    }
  } catch (err) {
    console.warn('Postgres auto-migration skipped or failed:', (err as Error).message);
  } finally {
    await client.end().catch(() => {});
  }
}
