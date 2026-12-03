import fs from 'fs';
import path from 'path';
import { Client } from 'pg';

function resolvePostgresConnectionString(): string | null {
  const candidates = [
    process.env.ADVENT_POSTGRES_URL_NON_POOLING,
    process.env.ADVENT_POSTGRES_URL,
    process.env.ADVENT_POSTGRES_PRISMA_URL,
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
        to_regprocedure('public.accept_family_invitation_atomic(text,uuid,text,text,text)')::text AS accept_atomic_fn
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
  } catch (err) {
    console.warn('Postgres auto-migration skipped or failed:', (err as Error).message);
  } finally {
    await client.end().catch(() => {});
  }
}
