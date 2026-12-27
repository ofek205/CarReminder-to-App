-- ==========================================================================
-- delete-account tombstone — 2026-12-27
--
-- Bug #DELETE-NOT-DELETING: delete_my_account('account') removed the public
-- rows but left auth.users, so the user could sign in again and
-- ensure_user_account() (or the orphan cron) created a new personal account.
--
-- WHAT THIS FILE DOES
--   1. Creates public.deleted_auth_users. delete_my_account('account') records
--      the user there in the same transaction that deletes their data.
--   2. Every provisioning path skips or rejects a recorded user:
--      ensure_user_account, handle_new_user, provision_orphan_users,
--      claim_migrated_account and the provision-orphan-users cron job.
--   3. The delete-account Edge Function then hard-deletes the auth user and
--      removes the tombstone. After that, provisioning also refuses a uid that
--      no longer exists in auth.users (an access token can outlive the user).
--
-- Base definitions (latest in the repo):
--   delete_my_account      supabase-ownership-integrity-2026-06-26.sql
--   ensure_user_account    supabase-fix-duplicate-personal-accounts-2026-05-31.sql
--   handle_new_user        supabase-harden-handle-new-user-2026-06-03.sql
--   provision_orphan_users supabase-signup-resilience.sql
--   claim_migrated_account supabase-claim-migrated-account-2026-06-27.sql
--   orphan cron            supabase-orphan-monitor-cron-2026-05-31.sql
--
-- 'data' mode and the must_transfer_ownership guard are unchanged.
-- Does not delete or backfill any existing user data.
--
-- Safe to re-run (idempotent). Run in Supabase Dashboard → SQL Editor,
-- then record it: node scripts/sql-ledger.cjs record supabase-delete-account-tombstone-2026-12-27.sql
--
-- DB SAFETY (שער 5): staging shares the DB with prod → this runs once and
-- affects prod immediately.
-- ==========================================================================

begin;
set local lock_timeout = '5s';

-- ── 1. Tombstones ──────────────────────────────────────────────────────────
-- No foreign key to auth.users: the row must be writable and readable
-- independently of the auth user. The Edge Function removes it afterwards.
create table if not exists public.deleted_auth_users (
  user_id     uuid        primary key,
  deleted_at  timestamptz not null default now()
);

alter table public.deleted_auth_users enable row level security;

-- No policies: anon and authenticated cannot read or write this table.
revoke all on table public.deleted_auth_users from public, anon, authenticated;
grant select, insert, update, delete on table public.deleted_auth_users to service_role;

comment on table public.deleted_auth_users is
  'Users whose account data was deleted and whose auth.users row is pending deletion. Blocks re-provisioning.';

-- ── 2. delete_my_account ───────────────────────────────────────────────────
create or replace function public.delete_my_account(mode text default 'data')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  v_account_ids uuid[];
  v_account_id uuid;
  v_vehicles_deleted int := 0;
  v_community_deleted int := 0;
  v_accounts_deleted int := 0;
  v_blocked text;
begin
  if uid is null then
    raise exception 'not_authenticated';
  end if;

  -- An admin viewing the app as this user must not delete the user's data.
  if coalesce(auth.jwt() ->> 'impersonated_by', '') <> '' then
    raise exception 'impersonation_not_allowed';
  end if;

  if mode not in ('data', 'account') then
    raise exception 'invalid_mode: must be "data" or "account"';
  end if;

  -- Serialize full deletion with every provisioning path for this user.
  if mode = 'account' then
    perform pg_advisory_xact_lock(hashtextextended('account-deletion:' || uid::text, 0));
  end if;

  -- Owned accounts — single source of truth is accounts.owner_user_id.
  -- (Previously counted role='בעלים', which could drift from owner_user_id.)
  select array_agg(id)
    into v_account_ids
    from public.accounts
   where owner_user_id = uid;

  if v_account_ids is null then
    v_account_ids := array[]::uuid[];
  end if;

  -- GUARD (ג7): never destroy a shared business account. If any owned account
  -- still has OTHER active members, block and require ownership transfer first.
  -- Applies to both modes — 'data' mode also deletes the (shared) vehicles.
  select string_agg(a.name, ', ')
    into v_blocked
    from public.accounts a
   where a.id = any(v_account_ids)
     and exists (
       select 1 from public.account_members m
        where m.account_id = a.id
          and m.user_id <> uid
          and m.status   = 'פעיל'
     );

  if v_blocked is not null and length(v_blocked) > 0 then
    raise exception 'must_transfer_ownership'
      using detail = 'חשבונות עם חברים פעילים: ' || v_blocked;
  end if;

  -- 0. workspace_audit_log first — cascade SET NULL would trip its immutable
  --    BEFORE UPDATE trigger. The trigger does NOT block DELETE.
  foreach v_account_id in array v_account_ids
  loop
    delete from public.workspace_audit_log where account_id = v_account_id;
  end loop;

  -- 1. B2B data BEFORE vehicles, in dependency order (routes.vehicle_id is
  --    ON DELETE RESTRICT).
  foreach v_account_id in array v_account_ids
  loop
    delete from public.driver_assignments where account_id = v_account_id;
    delete from public.routes              where account_id = v_account_id;
    delete from public.vehicle_expenses    where account_id = v_account_id;
  end loop;

  -- 2. Vehicles (ON DELETE CASCADE handles child tables).
  foreach v_account_id in array v_account_ids
  loop
    with del as (
      delete from public.vehicles where account_id = v_account_id returning 1
    )
    select v_vehicles_deleted + count(*) into v_vehicles_deleted from del;
  end loop;

  -- 3. Community content (user-scoped).
  with c1 as (delete from public.community_posts         where user_id = uid returning 1),
       c2 as (delete from public.community_comments      where user_id = uid returning 1),
       c3 as (delete from public.community_likes         where user_id = uid returning 1),
       c4 as (delete from public.community_reactions     where user_id = uid returning 1),
       c5 as (delete from public.community_saved         where user_id = uid returning 1),
       c6 as (delete from public.community_comment_likes where user_id = uid returning 1),
       c7 as (delete from public.community_notifications where user_id = uid returning 1)
  select (select count(*) from c1) + (select count(*) from c2) + (select count(*) from c3)
       + (select count(*) from c4) + (select count(*) from c5) + (select count(*) from c6)
       + (select count(*) from c7)
    into v_community_deleted;

  -- 4. User-scoped records that don't belong to an account.
  delete from public.user_profiles              where user_id = uid;
  delete from public.reminder_settings          where user_id = uid;
  delete from public.maintenance_reminder_prefs where user_id = uid;
  delete from public.app_notifications          where user_id = uid;

  if mode = 'data' then
    return jsonb_build_object(
      'ok', true,
      'mode', 'data',
      'vehicles_deleted', v_vehicles_deleted,
      'community_deleted', v_community_deleted,
      'accounts_deleted', 0
    );
  end if;

  -- 5. 'account' mode: leave shared workspaces (notify their owners/managers),
  --    then drop the accounts this user owns (guard above guarantees they have
  --    no other active members → safe to destroy).
  declare
    v_actor_email   text;
    v_actor_display text;
  begin
    select
      coalesce(nullif(u.raw_user_meta_data->>'full_name', ''), split_part(u.email, '@', 1)),
      u.email
    into v_actor_display, v_actor_email
    from auth.users u
    where u.id = uid;

    insert into public.app_notifications (user_id, type, title, body, data)
    select
      m.user_id,
      'workspace_member_left',
      'חבר עזב את הסביבה',
      coalesce(v_actor_display, v_actor_email, 'משתמש') || ' עזב את החשבון "' ||
        coalesce(a.name, 'חשבון עסקי') || '"',
      jsonb_build_object(
        'account_id',     a.id,
        'account_name',   a.name,
        'left_user_id',   uid,
        'left_email',     v_actor_email,
        'left_display',   v_actor_display
      )
    from public.account_members m
    join public.accounts a on a.id = m.account_id
    where m.account_id in (
      select account_id from public.account_members
       where user_id = uid and status = 'פעיל' and role <> 'בעלים'
    )
      and m.user_id <> uid
      and m.status = 'פעיל'
      and m.role in ('בעלים', 'מנהל');
  end;

  delete from public.account_members
    where user_id = uid;

  -- Destroy owned accounts (sole-member, per the guard above). Everything
  -- else cascades via account_id FKs.
  foreach v_account_id in array v_account_ids
  loop
    delete from public.accounts where id = v_account_id;
    v_accounts_deleted := v_accounts_deleted + 1;
  end loop;

  -- Block re-provisioning until the delete-account Edge Function removes
  -- the auth user. Same transaction: a failure rolls both back.
  insert into public.deleted_auth_users (user_id, deleted_at)
    values (uid, now())
    on conflict (user_id) do update set deleted_at = now();

  return jsonb_build_object(
    'ok', true,
    'mode', 'account',
    'vehicles_deleted', v_vehicles_deleted,
    'community_deleted', v_community_deleted,
    'accounts_deleted', v_accounts_deleted
  );
end $$;

revoke all on function public.delete_my_account(text) from public;
grant execute on function public.delete_my_account(text) to authenticated;

-- ── 3. ensure_user_account ─────────────────────────────────────────────────
create or replace function public.ensure_user_account()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  existing_account_id uuid;
  new_account_id uuid;
begin
  if uid is null then
    raise exception 'not_authenticated';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('account-deletion:' || uid::text, 0));

  if exists (select 1 from public.deleted_auth_users t where t.user_id = uid)
     or not exists (select 1 from auth.users au where au.id = uid) then
    raise exception 'account_deleted';
  end if;

  -- Fast path: user already has an active membership.
  select account_id into existing_account_id
    from public.account_members
   where user_id = uid
     and status = 'פעיל'
   order by (role = 'בעלים') desc, joined_at asc nulls last
   limit 1;

  if existing_account_id is not null then
    return existing_account_id;
  end if;

  -- Slow path: create a personal account. Wrapped so that if a
  -- concurrent path (the signup trigger) already created one and the
  -- unique index rejects this INSERT, we recover by returning theirs
  -- rather than failing the caller.
  begin
    insert into public.accounts (owner_user_id, type, created_via)
      values (uid, 'personal', 'bootstrap')
      returning id into new_account_id;

    insert into public.account_members (account_id, user_id, role, status, joined_at)
      values (new_account_id, uid, 'בעלים', 'פעיל', now());

    return new_account_id;
  exception when unique_violation then
    -- Lost the race — return the account the other path created.
    select account_id into existing_account_id
      from public.account_members
     where user_id = uid
       and status = 'פעיל'
     order by (role = 'בעלים') desc, joined_at asc nulls last
     limit 1;
    return existing_account_id;
  end;
end;
$$;

revoke all on function public.ensure_user_account() from public;
grant execute on function public.ensure_user_account() to authenticated;

-- ── 4. handle_new_user ─────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  new_account_id uuid;
BEGIN
  -- Deleted users must never be provisioned again.
  IF EXISTS (SELECT 1 FROM public.deleted_auth_users t WHERE t.user_id = NEW.id) THEN
    RETURN NEW;
  END IF;

  -- Already provisioned? (idempotent re-fire guard)
  IF EXISTS (
    SELECT 1
      FROM public.account_members am
      JOIN public.accounts a ON a.id = am.account_id
     WHERE am.user_id = NEW.id
       AND a.type    = 'personal'
       AND am.status = 'פעיל'
  ) THEN
    RETURN NEW;
  END IF;

  -- 1. Personal account + owner membership (name/type come from column DEFAULTs)
  BEGIN
    INSERT INTO public.accounts (owner_user_id)
      VALUES (NEW.id)
      RETURNING id INTO new_account_id;

    INSERT INTO public.account_members (account_id, user_id, role, status, joined_at)
      VALUES (new_account_id, NEW.id, 'בעלים', 'פעיל', now());
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'handle_new_user account bootstrap failed for user_id=%: %', NEW.id, sqlerrm;
    -- Persist the real cause so a silent orphan is no longer invisible.
    -- Nested + swallowed: logging can NEVER break the signup transaction.
    BEGIN
      INSERT INTO public.provisioning_errors (user_id, email, context, sqlstate, message)
        VALUES (NEW.id, NEW.email, 'handle_new_user.account', SQLSTATE, sqlerrm);
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
  END;

  -- 2. Reminder settings — default-on for email
  BEGIN
    INSERT INTO public.reminder_settings (
      user_id, remind_test_days_before, remind_insurance_days_before,
      remind_document_days_before, remind_maintenance_days_before,
      overdue_repeat_every_days, daily_job_hour, email_enabled, whatsapp_enabled
    ) VALUES (NEW.id, 14, 14, 14, 7, 3, 8, true, false)
    ON CONFLICT (user_id) DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'handle_new_user reminder_settings bootstrap failed for user_id=%: %', NEW.id, sqlerrm;
    BEGIN
      INSERT INTO public.provisioning_errors (user_id, email, context, sqlstate, message)
        VALUES (NEW.id, NEW.email, 'handle_new_user.reminder_settings', SQLSTATE, sqlerrm);
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
  END;

  RETURN NEW;
END;
$function$;

-- Trigger execution does not check the caller's EXECUTE privilege; only
-- creating the trigger does. Keep the auth admin able to recreate it.
revoke all on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.handle_new_user() to supabase_auth_admin;

-- ── 5. provision_orphan_users ──────────────────────────────────────────────
create or replace function public.provision_orphan_users()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  u record;
  new_account_id uuid;
  email_name text;
  count_fixed int := 0;
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;

  for u in
    select id, email
      from auth.users
     where not exists (
       select 1 from public.account_members
        where user_id = auth.users.id and status = 'פעיל'
     )
       and not exists (
       select 1 from public.deleted_auth_users t
        where t.user_id = auth.users.id
     )
  loop
    email_name := nullif(split_part(u.email, '@', 1), '');
    begin
      -- Re-check under the lock: the user may have been deleted since the
      -- cursor selected them, or provisioned by another path. Skip busy users;
      -- a later run picks them up if they are still orphans.
      if pg_try_advisory_xact_lock(hashtextextended('account-deletion:' || u.id::text, 0)) then
        if not exists (select 1 from public.deleted_auth_users t where t.user_id = u.id)
           and exists (select 1 from auth.users au where au.id = u.id)
           and not exists (select 1 from public.account_members am
                            where am.user_id = u.id and am.status = 'פעיל') then
          insert into public.accounts (owner_user_id, name)
            values (u.id, coalesce(email_name, 'חשבון'))
            returning id into new_account_id;

          insert into public.account_members (account_id, user_id, role, status, joined_at)
            values (new_account_id, u.id, 'בעלים', 'פעיל', now());

          count_fixed := count_fixed + 1;
        end if;
      end if;
    exception when others then
      insert into public.provisioning_errors (user_id, email, context, sqlstate, message)
        values (u.id, u.email, 'orphan_heal', sqlstate, sqlerrm);
    end;
  end loop;

  return count_fixed;
end;
$$;

revoke all on function public.provision_orphan_users() from public;
grant execute on function public.provision_orphan_users() to authenticated;

-- ── 6. claim_migrated_account ──────────────────────────────────────────────
create or replace function public.claim_migrated_account()
returns uuid                 -- claimed account_id, or null when there's no mapping
language plpgsql
security definer
set search_path = public
as $$
declare
  uid    uuid := auth.uid();
  v_email text;
  v_map  record;
begin
  if uid is null then
    raise exception 'not_authenticated';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('account-deletion:' || uid::text, 0));

  if exists (select 1 from public.deleted_auth_users t where t.user_id = uid)
     or not exists (select 1 from auth.users au where au.id = uid) then
    raise exception 'account_deleted';
  end if;

  select lower(btrim(email)) into v_email from auth.users where id = uid;
  if coalesce(v_email, '') = '' then
    return null;
  end if;

  -- Find an unclaimed mapping for this email. The table may not exist in some
  -- environments — treat that as "no migration".
  begin
    select * into v_map
      from public.migration_email_map
     where lower(email) = v_email
       and claimed_by_user_id is null
     limit 1;
  exception when undefined_table then
    return null;
  end;

  if not found or v_map.account_id is null then
    return null;
  end if;

  -- Link the owner membership (idempotent — skip if already a member).
  if not exists (
    select 1 from public.account_members
     where account_id = v_map.account_id and user_id = uid
  ) then
    insert into public.account_members (account_id, user_id, role, status, joined_at)
      values (v_map.account_id, uid, 'בעלים', 'פעיל', now());
  end if;

  -- Mark the mapping claimed.
  update public.migration_email_map
     set claimed_by_user_id = uid, claimed_at = now()
   where lower(email) = v_email and claimed_by_user_id is null;

  -- Best-effort profile pre-fill from migration data (only if no profile yet).
  -- Wrapped so a missing column / type mismatch never fails the claim itself.
  begin
    if not exists (select 1 from public.user_profiles where user_id = uid) then
      insert into public.user_profiles
        (user_id, phone, birth_date, driver_license_number, license_expiration_date)
      values
        (uid, v_map.phone, v_map.birth_date, v_map.driver_license_number, v_map.license_expiration_date);
    end if;
  exception when others then
    null;
  end;

  return v_map.account_id;
end $$;

revoke all on function public.claim_migrated_account() from public;
grant execute on function public.claim_migrated_account() to authenticated;

-- ── 7. Orphan cron ─────────────────────────────────────────────────────────
-- The job runs inline SQL. Change only its command, preserving the current
-- schedule (hourly at :07) and whether it is active. If the job is absent,
-- leave it absent rather than creating a new background job.
-- An unexpected command aborts the migration so nothing is overwritten blindly.
do $cron_update$
declare
  j record;
  v_command text := $cron_command$
  DO $inner$
  DECLARE
    u record;
    new_account_id uuid;
    v_count int := 0;
  BEGIN
    FOR u IN
      SELECT id, email FROM auth.users
       WHERE NOT EXISTS (
         SELECT 1 FROM public.account_members
          WHERE user_id = auth.users.id AND status = 'פעיל')
         AND NOT EXISTS (
         SELECT 1 FROM public.deleted_auth_users t
          WHERE t.user_id = auth.users.id)
    LOOP
      BEGIN
        IF pg_try_advisory_xact_lock(hashtextextended('account-deletion:' || u.id::text, 0)) THEN
          IF NOT EXISTS (SELECT 1 FROM public.deleted_auth_users t WHERE t.user_id = u.id)
             AND EXISTS (SELECT 1 FROM auth.users au WHERE au.id = u.id)
             AND NOT EXISTS (SELECT 1 FROM public.account_members am
                              WHERE am.user_id = u.id AND am.status = 'פעיל') THEN
            INSERT INTO public.accounts (owner_user_id, name)
              VALUES (u.id, COALESCE(NULLIF(split_part(u.email,'@',1),''),'חשבון'))
              RETURNING id INTO new_account_id;
            INSERT INTO public.account_members (account_id, user_id, role, status, joined_at)
              VALUES (new_account_id, u.id, 'בעלים', 'פעיל', now());
            v_count := v_count + 1;
          END IF;
        END IF;
      EXCEPTION WHEN OTHERS THEN
        NULL;  -- a single bad user must not abort the whole sweep
      END;
    END LOOP;

    -- Healed orphans => signup provisioning is still failing silently => alert.
    IF v_count > 0 THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.admin_alerts
         WHERE kind = 'orphan_users_healed'
           AND created_at >= now() - interval '4 hours'
      ) THEN
        INSERT INTO public.admin_alerts
          (kind, severity, title, message, context, first_seen_at, last_seen_at, count)
        VALUES (
          'orphan_users_healed', 'high',
          'משתמשים ללא חשבון תוקנו אוטומטית',
          format('נמצאו ותוקנו %s משתמשים ללא חשבון — signup provisioning נכשל בשקט. כדאי לבדוק את handle_new_user.', v_count),
          jsonb_build_object('healed_count', v_count),
          now(), now(), v_count
        );
      END IF;
    END IF;
  END $inner$;
$cron_command$;
begin
  if to_regclass('cron.job') is null then
    raise notice 'delete-account-tombstone: pg_cron is not installed; no cron job updated';
    return;
  end if;

  for j in
    execute $q$select jobid, jobname, command from cron.job
               where jobname like 'provision-orphan-users%'$q$
  loop
    if position('deleted_auth_users' in j.command) > 0 then
      continue;
    end if;
    if position('provision_orphan_users' in j.command) > 0
       and position('insert into' in lower(j.command)) = 0 then
      -- Calls the function, which this migration already updated.
      continue;
    end if;
    if position('INSERT INTO public.accounts' in j.command) = 0
       or position('orphan_users_healed' in j.command) = 0 then
      raise exception 'delete-account-tombstone: unexpected command in cron job %; review it before applying', j.jobname;
    end if;
    execute 'select cron.alter_job(job_id := $1, command := $2)'
      using j.jobid, v_command;
  end loop;
end
$cron_update$;

commit;

notify pgrst, 'reload schema';

-- Verify after applying:
--   select relrowsecurity from pg_class where oid = 'public.deleted_auth_users'::regclass;  -- true
--   select * from pg_policies where schemaname = 'public' and tablename = 'deleted_auth_users'; -- 0 rows
--   select jobname, schedule, active, position('deleted_auth_users' in command) > 0 as guarded
--     from cron.job where jobname like 'provision-orphan-users%';
