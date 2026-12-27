-- Tasks that know about school holidays, one-off dates and changes for a single date.
alter table public.tasks
  add column if not exists season text not null default 'always' check (season in ('always', 'term', 'holidays')),
  add column if not exists on_date date,
  add column if not exists overrides jsonb not null default '{}'::jsonb;
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'settings') then
    alter publication supabase_realtime add table public.settings;
  end if;
end $$;
