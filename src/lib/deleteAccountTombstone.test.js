import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { cwd } from 'node:process';

const read = (f) => readFileSync(path.join(cwd(), f), 'utf8');
const sql = read('supabase-delete-account-tombstone-2026-12-27.sql');

function fn(name) {
  const m = sql.match(new RegExp('create or replace function public\\.' + name + '\\(', 'i'));
  if (!m) throw new Error('missing ' + name);
  const rest = sql.slice(m.index);
  const next = rest.slice(10).search(/create or replace function /i);
  return next === -1 ? rest : rest.slice(0, next + 10);
}

describe('delete-account tombstone migration', () => {
  it('rejects impersonated deletion before validating or deleting', () => {
    const d = fn('delete_my_account');
    const guard = d.indexOf("auth.jwt() ->> 'impersonated_by'");
    expect(guard).toBeGreaterThan(d.indexOf("raise exception 'not_authenticated'"));
    expect(guard).toBeLessThan(d.indexOf('if mode not in'));
  });

  it('creates a private tombstone table', () => {
    expect(sql).toMatch(/create table if not exists public\.deleted_auth_users/i);
    expect(sql).toMatch(/alter table public\.deleted_auth_users enable row level security/i);
    expect(sql).toMatch(/revoke all on table public\.deleted_auth_users from public, anon, authenticated/i);
    expect(sql).not.toMatch(/create policy/i);
  });

  it('records a tombstone only in account mode and preserves existing guards', () => {
    const d = fn('delete_my_account');
    const dataReturn = d.indexOf("'mode', 'data'");
    const tombstone = d.indexOf('insert into public.deleted_auth_users');
    expect(d).toContain("raise exception 'must_transfer_ownership'");
    expect(dataReturn).toBeGreaterThan(-1);
    expect(tombstone).toBeGreaterThan(dataReturn);
    expect(tombstone).toBeLessThan(d.indexOf("'mode', 'account'"));
    expect(d).toMatch(/on conflict \(user_id\) do update set deleted_at = now\(\)/i);
  });

  it.each(['ensure_user_account', 'handle_new_user', 'provision_orphan_users', 'claim_migrated_account'])(
    '%s checks the tombstone',
    (name) => {
      expect(fn(name)).toContain('public.deleted_auth_users');
    },
  );

  it('updates the inline orphan cron without changing its schedule', () => {
    const cron = sql.slice(sql.indexOf('do $cron_update$'));
    expect(cron).toContain('public.deleted_auth_users');
    expect(cron).toContain('cron.alter_job');
    expect(cron).not.toMatch(/cron\.schedule\s*\(/);
  });

  it('declares that delete-account deploys with JWT verification', () => {
    const fn = read('supabase/functions/delete-account/index.ts');
    expect(fn).toContain('Verify JWT: ON');
    expect(fn).not.toMatch(/no-verify-jwt|verify[ _-]?jwt[^A-Za-z0-9_]*off/i);
  });
});
