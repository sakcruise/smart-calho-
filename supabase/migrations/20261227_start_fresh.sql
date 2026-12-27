-- "Start fresh from today": clears ticks and streaks (and stars, if asked) but keeps the tasks. Can be undone.
create table if not exists public.task_resets (
  household_id uuid primary key references public.households(id) on delete cascade,
  made_at timestamptz not null default now(),
  data jsonb not null
);
alter table public.task_resets enable row level security;  -- no policies: only the functions below may touch it
revoke all on public.task_resets from anon, authenticated;

create or replace function public.reset_tasks(p_day date, p_clear_stars boolean) returns timestamptz
language plpgsql security definer set search_path to 'public' as $$
declare h uuid := public.current_household_id();
begin
  if h is null then raise exception 'not allowed'; end if;
  if p_day is null or p_day not between current_date - 1 and current_date + 1 then raise exception 'wrong date'; end if;

  insert into task_resets (household_id, made_at, data) values (h, now(), jsonb_build_object(
    'tasks', (select coalesce(jsonb_agg(t), '[]') from tasks t where household_id = h),
    'task_completions', (select coalesce(jsonb_agg(t), '[]') from task_completions t where household_id = h),
    'star_ledger', (select coalesce(jsonb_agg(t), '[]') from star_ledger t where household_id = h),
    'rewards', (select coalesce(jsonb_agg(t), '[]') from rewards t where household_id = h)))
  on conflict (household_id) do update set made_at = excluded.made_at, data = excluded.data;

  if p_clear_stars then
    -- A surprise keeps the same number of stars still to go; one already earned stays earned.
    update rewards r set
      unlocked_at = case when r.unlocked_at is null and r.star_target <= e.earned then now() else r.unlocked_at end,
      star_target = case when r.unlocked_at is null and r.star_target > e.earned then r.star_target - e.earned else r.star_target end
    from (select w.id, coalesce((select sum(delta) from star_ledger s where s.member_id = w.member_id and s.household_id = h and delta > 0), 0)::int as earned
          from rewards w where w.household_id = h) e
    where e.id = r.id and r.household_id = h and r.is_surprise and r.claimed_at is null;
    delete from star_ledger where household_id = h;
  else
    -- Today starts clean, so the same task can't earn its stars twice.
    delete from star_ledger where household_id = h and date = p_day and source in ('task', 'routine_bonus', 'streak');
  end if;
  delete from task_completions where household_id = h;
  delete from tasks where household_id = h and on_date < p_day;
  -- New from today, in the same order, without day changes up to today
  update tasks t set
    created_at = now() - interval '1 second' + o.n * interval '1 millisecond',
    overrides = (select coalesce(jsonb_object_agg(k, v), '{}') from jsonb_each(t.overrides) as c(k, v) where k > p_day::text)
  from (select id, row_number() over (order by sort_order, created_at) as n from tasks where household_id = h) o
  where o.id = t.id and t.household_id = h;
  return now();
end $$;

create or replace function public.undo_reset_tasks() returns void
language plpgsql security definer set search_path to 'public' as $$
declare h uuid := public.current_household_id(); d jsonb;
begin
  if h is null then raise exception 'not allowed'; end if;
  select data into d from task_resets where household_id = h and made_at > now() - interval '24 hours' for update;
  if d is null then raise exception 'nothing to undo'; end if;
  delete from star_ledger where household_id = h;
  delete from task_completions where household_id = h;
  -- Tasks still there get their old dates back; finished one-offs return; tasks deleted since stay deleted.
  update tasks t set created_at = o.created_at, overrides = o.overrides
    from jsonb_populate_recordset(null::tasks, d->'tasks') o where o.id = t.id and t.household_id = h;
  insert into tasks select o.* from jsonb_populate_recordset(null::tasks, d->'tasks') o
    where o.household_id = h and o.on_date < (select made_at from task_resets where household_id = h)::date on conflict (id) do nothing;
  insert into task_completions select c.* from jsonb_populate_recordset(null::task_completions, d->'task_completions') c
    where c.household_id = h and exists (select 1 from tasks t where t.id = c.task_id) and exists (select 1 from family_members m where m.id = c.member_id);
  insert into star_ledger select (jsonb_populate_record(null::star_ledger, to_jsonb(s) || jsonb_build_object('completion_id',
      (select c.id from task_completions c where c.id = s.completion_id)))).*
    from jsonb_populate_recordset(null::star_ledger, d->'star_ledger') s
    where s.household_id = h and exists (select 1 from family_members m where m.id = s.member_id);
  update rewards r set star_target = o.star_target, unlocked_at = o.unlocked_at
    from jsonb_populate_recordset(null::rewards, d->'rewards') o where o.id = r.id and r.household_id = h;
  delete from task_resets where household_id = h;
end $$;

/* When the last reset was, while it can still be undone. */
create or replace function public.last_task_reset() returns timestamptz
language sql stable security definer set search_path to 'public' as $$
  select made_at from task_resets where household_id = public.current_household_id() and made_at > now() - interval '24 hours'
$$;

revoke execute on function public.reset_tasks(date, boolean), public.undo_reset_tasks(), public.last_task_reset() from public, anon;
grant execute on function public.reset_tasks(date, boolean), public.undo_reset_tasks(), public.last_task_reset() to authenticated;
