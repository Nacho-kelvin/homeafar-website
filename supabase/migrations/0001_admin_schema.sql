-- HomeAFar admin dashboard: schema, Row Level Security, storage and audit logging.
--
-- Safe to run more than once: every statement is idempotent, nothing is dropped
-- except this migration's own policies/triggers (so they can be re-created), and
-- no existing table or row is deleted. If a table with the same name already
-- exists, `create table if not exists` leaves it untouched and the `add column
-- if not exists` statements below only add what is missing. Inspect your existing
-- project first (see docs/ADMIN_SETUP.md, "Existing tables") and compare column names.
--
-- Run in: Supabase Dashboard > SQL Editor, or `supabase db push`.

begin;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin profiles / roles
--   super_admin : everything, including managing admin accounts
--   admin       : everything except managing admin accounts
--   editor      : website content only (events, stories, opportunities, site content, media)
-- There is no public sign-up. A profile row is what makes an Auth user an admin.
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text,
  full_name   text,
  role        text not null default 'editor'
              check (role in ('super_admin', 'admin', 'editor')),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table public.profiles add column if not exists email text;
alter table public.profiles add column if not exists full_name text;
alter table public.profiles add column if not exists role text not null default 'editor';
alter table public.profiles add column if not exists is_active boolean not null default true;
alter table public.profiles add column if not exists created_at timestamptz not null default now();
alter table public.profiles add column if not exists updated_at timestamptz not null default now();

-- SECURITY DEFINER so policies on other tables can read profiles without recursion.
create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.is_active
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.is_active and p.role in ('super_admin', 'admin')
  );
$$;

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.is_active and p.role = 'super_admin'
  );
$$;

revoke all on function public.is_staff(), public.is_admin(), public.is_super_admin() from public;
grant execute on function public.is_staff(), public.is_admin(), public.is_super_admin()
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Form submissions (written only by the server-side /api/forms function)
-- ---------------------------------------------------------------------------

create table if not exists public.contact_messages (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (char_length(name) between 1 and 200),
  email           text not null check (email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' and char_length(email) <= 254),
  category        text check (char_length(category) <= 200),
  message         text not null check (char_length(message) between 1 and 5000),
  consent         boolean not null default false,
  is_read         boolean not null default false,
  status          text not null default 'pending' check (status in ('pending', 'resolved')),
  internal_notes  text check (char_length(internal_notes) <= 5000),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists public.membership_applications (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (char_length(name) between 1 and 200),
  email           text not null check (email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' and char_length(email) <= 254),
  category        text check (char_length(category) <= 200),
  message         text check (char_length(message) <= 5000),
  consent         boolean not null default false,
  status          text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  internal_notes  text check (char_length(internal_notes) <= 5000),
  reviewed_by     uuid references auth.users (id) on delete set null,
  reviewed_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists public.volunteer_applications (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (char_length(name) between 1 and 200),
  email           text not null check (email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' and char_length(email) <= 254),
  category        text check (char_length(category) <= 200),
  message         text check (char_length(message) <= 5000),
  consent         boolean not null default false,
  status          text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  internal_notes  text check (char_length(internal_notes) <= 5000),
  reviewed_by     uuid references auth.users (id) on delete set null,
  reviewed_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists public.partnership_enquiries (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (char_length(name) between 1 and 200),
  email           text not null check (email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' and char_length(email) <= 254),
  category        text check (char_length(category) <= 200),
  message         text check (char_length(message) <= 5000),
  consent         boolean not null default false,
  status          text not null default 'new' check (status in ('new', 'in_review', 'accepted', 'declined')),
  internal_notes  text check (char_length(internal_notes) <= 5000),
  reviewed_by     uuid references auth.users (id) on delete set null,
  reviewed_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists public.newsletter_subscribers (
  id               uuid primary key default gen_random_uuid(),
  email            text not null unique
                   check (email = lower(email) and email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' and char_length(email) <= 254),
  name             text check (char_length(name) <= 200),
  status           text not null default 'subscribed' check (status in ('subscribed', 'unsubscribed')),
  consent          boolean not null default false,
  subscribed_at    timestamptz not null default now(),
  unsubscribed_at  timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Website content
-- ---------------------------------------------------------------------------

create table if not exists public.events (
  id                 uuid primary key default gen_random_uuid(),
  title              text not null check (char_length(title) between 1 and 200),
  slug               text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  description        text check (char_length(description) <= 4000),
  location           text check (char_length(location) <= 200),
  starts_on          date not null,
  ends_on            date,
  image_url          text check (image_url is null or image_url ~ '^https://'),
  registration_open  boolean not null default true,
  is_published       boolean not null default false,
  published_at       timestamptz,
  created_by         uuid references auth.users (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on)
);

create table if not exists public.event_registrations (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid references public.events (id) on delete set null,
  event_title text check (char_length(event_title) <= 200),
  name        text not null check (char_length(name) between 1 and 200),
  email       text not null check (email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' and char_length(email) <= 254),
  message     text check (char_length(message) <= 5000),
  consent     boolean not null default false,
  status      text not null default 'registered' check (status in ('registered', 'confirmed', 'cancelled', 'attended')),
  internal_notes text check (char_length(internal_notes) <= 5000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.stories (
  id            uuid primary key default gen_random_uuid(),
  title         text not null check (char_length(title) between 1 and 200),
  slug          text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  summary       text check (char_length(summary) <= 600),
  body          text check (char_length(body) <= 30000),
  author        text check (char_length(author) <= 200),
  image_url     text check (image_url is null or image_url ~ '^https://'),
  is_published  boolean not null default false,
  published_at  timestamptz,
  created_by    uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table if not exists public.opportunities (
  id            uuid primary key default gen_random_uuid(),
  title         text not null check (char_length(title) between 1 and 200),
  category      text check (char_length(category) <= 100),
  description   text check (char_length(description) <= 4000),
  source_url    text check (source_url is null or source_url ~* '^https?://'),
  image_url     text check (image_url is null or image_url ~ '^https://'),
  expires_on    date,
  is_published  boolean not null default false,
  created_by    uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- Homepage content, featured sections, community announcements, organisational updates.
create table if not exists public.site_content (
  id            uuid primary key default gen_random_uuid(),
  section       text not null check (section in ('homepage', 'featured', 'announcements', 'updates')),
  title         text not null check (char_length(title) between 1 and 200),
  body          text check (char_length(body) <= 8000),
  link_url      text check (link_url is null or link_url ~* '^(https?://|/)'),
  image_url     text check (image_url is null or image_url ~ '^https://'),
  sort_order    integer not null default 0,
  is_published  boolean not null default false,
  created_by    uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Audit log (written only by triggers; readable by admins; never editable)
-- ---------------------------------------------------------------------------

create table if not exists public.admin_activity_logs (
  id           bigint generated always as identity primary key,
  actor_id     uuid references auth.users (id) on delete set null,
  actor_email  text,
  action       text not null,
  table_name   text not null,
  record_id    text,
  summary      text,
  details      jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

create index if not exists contact_messages_created_idx     on public.contact_messages (created_at desc);
create index if not exists contact_messages_status_idx      on public.contact_messages (status, is_read);
create index if not exists contact_messages_email_idx       on public.contact_messages (lower(email));
create index if not exists membership_applications_created_idx on public.membership_applications (created_at desc);
create index if not exists membership_applications_status_idx  on public.membership_applications (status);
create index if not exists volunteer_applications_created_idx  on public.volunteer_applications (created_at desc);
create index if not exists volunteer_applications_status_idx   on public.volunteer_applications (status);
create index if not exists partnership_enquiries_created_idx   on public.partnership_enquiries (created_at desc);
create index if not exists partnership_enquiries_status_idx    on public.partnership_enquiries (status);
create index if not exists newsletter_subscribers_status_idx   on public.newsletter_subscribers (status, created_at desc);
create index if not exists events_public_idx                   on public.events (is_published, starts_on);
create index if not exists event_registrations_event_idx       on public.event_registrations (event_id, created_at desc);
create index if not exists event_registrations_created_idx     on public.event_registrations (created_at desc);
create index if not exists stories_public_idx                  on public.stories (is_published, published_at desc);
create index if not exists opportunities_public_idx            on public.opportunities (is_published, expires_on);
create index if not exists site_content_section_idx            on public.site_content (section, is_published, sort_order);
create index if not exists admin_activity_logs_created_idx     on public.admin_activity_logs (created_at desc);

-- ---------------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array[
    'profiles', 'contact_messages', 'membership_applications', 'volunteer_applications',
    'partnership_enquiries', 'newsletter_subscribers', 'events', 'event_registrations',
    'stories', 'opportunities', 'site_content'
  ] loop
    execute format('drop trigger if exists set_updated_at on public.%I', t);
    execute format(
      'create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Audit trigger. Skips requests with no signed-in user (public form inserts made
-- by the server with the service role) so only real admin actions are recorded.
-- Stores a short title and which of status / is_published / role / is_active
-- changed; it deliberately does not copy personal data into the log.
-- ---------------------------------------------------------------------------

create or replace function public.log_admin_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor    uuid := auth.uid();
  o        jsonb;
  n        jsonb;
  rec      jsonb;
  changed  jsonb := '{}'::jsonb;
  k        text;
  actor_mail text;
begin
  if actor is null then
    return coalesce(new, old);
  end if;

  o := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) else null end;
  n := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) else null end;
  rec := coalesce(n, o);

  if tg_op = 'UPDATE' then
    foreach k in array array['status', 'is_published', 'role', 'is_active'] loop
      if (o -> k) is distinct from (n -> k) then
        changed := changed || jsonb_build_object(k, jsonb_build_object('from', o -> k, 'to', n -> k));
      end if;
    end loop;
    -- Opening a message or saving a note is not worth logging; content edits are.
    if changed = '{}'::jsonb
       and tg_table_name not in ('events', 'stories', 'opportunities', 'site_content') then
      return new;
    end if;
  end if;

  select p.email into actor_mail from public.profiles p where p.id = actor;

  insert into public.admin_activity_logs (actor_id, actor_email, action, table_name, record_id, summary, details)
  values (
    actor,
    actor_mail,
    tg_op,
    tg_table_name,
    rec ->> 'id',
    left(coalesce(rec ->> 'title', rec ->> 'name', rec ->> 'email'), 120),
    changed
  );

  return coalesce(new, old);
end;
$$;

revoke all on function public.log_admin_activity() from public;

do $$
declare t text;
begin
  foreach t in array array[
    'profiles', 'contact_messages', 'membership_applications', 'volunteer_applications',
    'partnership_enquiries', 'newsletter_subscribers', 'events', 'event_registrations',
    'stories', 'opportunities', 'site_content'
  ] loop
    execute format('drop trigger if exists log_admin_activity on public.%I', t);
    execute format(
      'create trigger log_admin_activity after insert or update or delete on public.%I for each row execute function public.log_admin_activity()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

-- Admin-only tables: inbox data and personal information.
do $$
declare t text;
begin
  foreach t in array array[
    'contact_messages', 'membership_applications', 'volunteer_applications',
    'partnership_enquiries', 'newsletter_subscribers', 'event_registrations'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists admin_all on public.%I', t);
    execute format(
      'create policy admin_all on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;

-- Content tables: any active staff member (including editors) can manage them;
-- the public can read only what is published.
do $$
declare t text;
begin
  foreach t in array array['events', 'stories', 'opportunities', 'site_content'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists staff_all on public.%I', t);
    execute format(
      'create policy staff_all on public.%I for all to authenticated using (public.is_staff()) with check (public.is_staff())', t);
    execute format('drop policy if exists public_read_published on public.%I', t);
  end loop;
end $$;

create policy public_read_published on public.events
  for select to anon, authenticated using (is_published);
create policy public_read_published on public.stories
  for select to anon, authenticated using (is_published and (published_at is null or published_at <= now()));
create policy public_read_published on public.opportunities
  for select to anon, authenticated using (is_published);
create policy public_read_published on public.site_content
  for select to anon, authenticated using (is_published);

-- Profiles: you can read your own row (the dashboard needs your role); admins can
-- read all; only a super admin can create, change or remove admin accounts.
alter table public.profiles enable row level security;
drop policy if exists own_or_admin_read on public.profiles;
drop policy if exists super_admin_write on public.profiles;
create policy own_or_admin_read on public.profiles
  for select to authenticated using (id = auth.uid() or public.is_admin());
create policy super_admin_write on public.profiles
  for all to authenticated using (public.is_super_admin()) with check (public.is_super_admin());

-- Audit log: admins can read. There is no insert/update/delete policy, so nobody
-- can write or alter it from the browser; the SECURITY DEFINER trigger writes it.
alter table public.admin_activity_logs enable row level security;
drop policy if exists admin_read on public.admin_activity_logs;
create policy admin_read on public.admin_activity_logs
  for select to authenticated using (public.is_admin());

-- ---------------------------------------------------------------------------
-- Table privileges (RLS above still decides which rows)
-- ---------------------------------------------------------------------------

grant select on public.events, public.stories, public.opportunities, public.site_content to anon;
grant select, insert, update, delete on
  public.profiles, public.contact_messages, public.membership_applications,
  public.volunteer_applications, public.partnership_enquiries, public.newsletter_subscribers,
  public.events, public.event_registrations, public.stories, public.opportunities,
  public.site_content
  to authenticated;
grant select on public.admin_activity_logs to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- ---------------------------------------------------------------------------
-- Storage: one public-read bucket for images. Only staff can write. SVG is
-- excluded on purpose (it can carry scripts); 5 MB limit per file.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "media public read" on storage.objects;
drop policy if exists "media staff insert" on storage.objects;
drop policy if exists "media staff update" on storage.objects;
drop policy if exists "media staff delete" on storage.objects;

create policy "media public read" on storage.objects
  for select to anon, authenticated using (bucket_id = 'media');
create policy "media staff insert" on storage.objects
  for insert to authenticated with check (bucket_id = 'media' and public.is_staff());
create policy "media staff update" on storage.objects
  for update to authenticated using (bucket_id = 'media' and public.is_staff())
  with check (bucket_id = 'media' and public.is_staff());
create policy "media staff delete" on storage.objects
  for delete to authenticated using (bucket_id = 'media' and public.is_staff());

commit;
