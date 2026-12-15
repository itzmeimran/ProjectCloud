-- Project Cloud stores metadata here. Object bytes and signing credentials stay outside the database.
create table public.cloud_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (length(btrim(display_name)) between 1 and 80),
  quota_bytes bigint not null default 100000000000 check (quota_bytes >= 0),
  created_at timestamptz not null default now()
);

create table public.cloud_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  theme text not null default 'system' check (theme in ('system','light','dark')),
  layout text not null default 'list' check (layout in ('list','grid')),
  locale text not null default 'en',
  wifi_only boolean not null default true,
  auto_backup boolean not null default false,
  include_videos boolean not null default false,
  notify_uploads boolean not null default true,
  notify_shares boolean not null default true,
  notify_storage boolean not null default true
);

create table public.cloud_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  parent_id uuid,
  name text not null check (name = btrim(name) and length(name) between 1 and 255
    and name not in ('.','..') and strpos(name,'/') = 0 and strpos(name,chr(92)) = 0),
  kind text not null check (kind in ('folder','document','image','video','audio','other')),
  size_bytes bigint not null default 0 check (size_bytes >= 0),
  mime_type text,
  created_at timestamptz not null default now(),
  modified_at timestamptz not null default now(),
  trashed_at timestamptz,
  unique (owner_id,id),
  foreign key (owner_id,parent_id) references public.cloud_items(owner_id,id) on delete cascade,
  check (parent_id is distinct from id),
  check (kind <> 'folder' or (size_bytes = 0 and mime_type is null))
);
create unique index cloud_sibling_name on public.cloud_items (owner_id,parent_id,lower(name))
  nulls not distinct where trashed_at is null;
create index cloud_children on public.cloud_items(owner_id,parent_id,modified_at desc);
create index cloud_trash on public.cloud_items(owner_id,trashed_at desc) where trashed_at is not null;

-- Serialize changes to each owner's tree, including concurrent moves.
create function public.cloud_check_tree() returns trigger
language plpgsql set search_path = '' as $$
declare cursor_id uuid := new.parent_id;
begin
  if tg_op = 'UPDATE' and (old.owner_id,old.id,old.kind) is distinct from (new.owner_id,new.id,new.kind) then
    raise exception 'Item identity and kind are immutable';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.owner_id::text,0));
  while cursor_id is not null loop
    if cursor_id = new.id then raise exception 'Circular folder reference'; end if;
    select parent_id into cursor_id from public.cloud_items
      where owner_id = new.owner_id and id = cursor_id and kind = 'folder' and trashed_at is null;
    if not found then raise exception 'Invalid parent folder'; end if;
  end loop;
  new.modified_at := now();
  return new;
end $$;
revoke all on function public.cloud_check_tree() from public, anon, authenticated;
create trigger cloud_tree before insert or update on public.cloud_items
  for each row execute function public.cloud_check_tree();

-- Object locators are accessible to the trusted storage service only.
create table public.cloud_objects (
  item_id uuid primary key references public.cloud_items(id) on delete cascade,
  provider text not null,
  object_key text not null,
  unique(provider,object_key)
);

create table public.cloud_item_state (
  user_id uuid not null references auth.users(id) on delete cascade,
  item_id uuid not null references public.cloud_items(id) on delete cascade,
  favorite boolean not null default false,
  accessed_at timestamptz,
  primary key(user_id,item_id)
);
create index cloud_state_item on public.cloud_item_state(item_id);
create index cloud_recent on public.cloud_item_state(user_id,accessed_at desc) where accessed_at is not null;

create table public.cloud_shares (
  owner_id uuid not null,
  item_id uuid not null,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  permission text not null check (permission in ('viewer','editor')),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (owner_id,item_id,recipient_id),
  foreign key (owner_id,item_id) references public.cloud_items(owner_id,id) on delete cascade,
  check (owner_id <> recipient_id)
);
create index cloud_received on public.cloud_shares(recipient_id,item_id);

create table public.cloud_transfers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  item_id uuid references public.cloud_items(id) on delete set null,
  direction text not null check (direction in ('upload','download')),
  status text not null check (status in ('queued','running','paused','complete','failed','cancelled')),
  total_bytes bigint not null check (total_bytes >= 0),
  transferred_bytes bigint not null default 0 check (transferred_bytes between 0 and total_bytes),
  created_at timestamptz not null default now(),
  check (status <> 'complete' or transferred_bytes = total_bytes)
);
create index cloud_job_user on public.cloud_transfers(user_id,created_at desc);
create index cloud_job_item on public.cloud_transfers(item_id);
create table public.cloud_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  message text not null check (length(message) between 1 and 1000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index cloud_inbox on public.cloud_notifications(user_id,created_at desc);

do $$
declare relation text;
begin
  foreach relation in array array['cloud_profiles','cloud_preferences','cloud_items','cloud_objects',
    'cloud_item_state','cloud_shares','cloud_transfers','cloud_notifications'] loop
    execute format('alter table public.%I enable row level security', relation);
    execute format('revoke all on public.%I from public, anon, authenticated', relation);
    execute format('grant select,insert,update,delete on public.%I to service_role', relation);
  end loop;
end $$;

grant select on public.cloud_profiles,public.cloud_preferences,public.cloud_items,public.cloud_item_state,
  public.cloud_shares,public.cloud_transfers,public.cloud_notifications to authenticated;
grant insert(user_id,display_name),update(display_name) on public.cloud_profiles to authenticated;
grant insert,update on public.cloud_preferences to authenticated;
grant insert,update,delete on public.cloud_item_state to authenticated;
grant update(read_at) on public.cloud_notifications to authenticated;
-- Only trusted services can finalize uploads, edit the tree, change quotas or issue grants.
create policy own_profile on public.cloud_profiles to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_preferences on public.cloud_preferences to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_items on public.cloud_items for select to authenticated
  using (owner_id = (select auth.uid()));
create policy own_state on public.cloud_item_state to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and
    exists (select 1 from public.cloud_items i where i.id = item_id and i.owner_id = (select auth.uid())));
create policy visible_grants on public.cloud_shares for select to authenticated
  using (owner_id = (select auth.uid()) or
    (recipient_id = (select auth.uid()) and (expires_at is null or expires_at > now())));
create policy own_transfers on public.cloud_transfers for select to authenticated
  using (user_id = (select auth.uid()));
create policy own_inbox on public.cloud_notifications to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
