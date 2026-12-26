begin;
-- Central Trash is the admin-only portion of the existing purge queue.
-- Reuse encrypted object references and deadlines. No physical copies or new grants.
create or replace view cloud_private.central_trash as
select owner_id,item_id,deleted_at,purge_at from cloud_private.library_purges
where deleted_at is not null or purge_at<=now();
revoke all on cloud_private.central_trash from public,anon,authenticated;

create or replace view cloud_private.usage as
select p.user_id,p.display_name,p.quota_bytes,f.committed_bytes,r.reserved_bytes,
  greatest(0::bigint,p.quota_bytes-f.committed_bytes-r.reserved_bytes) as available_bytes,
  case when p.quota_bytes=0 then null
       else round(100.0*(f.committed_bytes::numeric+r.reserved_bytes)/p.quota_bytes,2) end as utilization_pct,
  f.committed_bytes::numeric+r.reserved_bytes > p.quota_bytes as over_limit
from public.cloud_profiles p
cross join lateral (select (coalesce(sum(size_bytes),0) + coalesce((
  select sum(bytes) from cloud_private.vault_files where user_id=p.user_id and receipt is not null and not deleted
),0))::bigint as committed_bytes from public.cloud_items where owner_id=p.user_id and kind<>'folder'
  and not exists(select from cloud_private.central_trash c
    where c.owner_id=p.user_id and c.item_id=cloud_items.id)) f
cross join lateral (select (coalesce(sum(total_bytes),0) + coalesce((
  select sum(bytes) from cloud_private.vault_files where user_id=p.user_id and receipt is null and not deleted
),0))::bigint as reserved_bytes from public.cloud_transfers where user_id=p.user_id and direction='upload'
    and status in ('queued','running','paused')) r;

create or replace function cloud_private.trash_bytes(subject uuid) returns bigint
language sql stable set search_path='' as $$
  with recursive trash(id) as (
    select id from public.cloud_items where owner_id=subject and trashed_at is not null
    union
    select i.id from public.cloud_items i join trash t on t.id=i.parent_id where i.owner_id=subject
  )
  select coalesce(sum(i.size_bytes),0)::bigint from trash t join public.cloud_items i on i.id=t.id
  where i.kind<>'folder' and not exists (
    select from cloud_private.central_trash c where c.owner_id=subject and c.item_id=i.id)
$$;

create or replace function public.cloud_vault_bytes() returns bigint
language sql stable security definer set search_path='' as $$
  select coalesce(sum(bytes),0)::bigint from cloud_private.vault_files
  where user_id=(select auth.uid()) and (select cloud_private.session_allowed())
    and receipt is not null and not deleted
$$;
revoke all on function public.cloud_vault_bytes() from public,anon,service_role;
grant execute on function public.cloud_vault_bytes() to authenticated;

create or replace function cloud_private.restore_trash(subject uuid, roots uuid[], administrator boolean)
returns void language plpgsql set search_path='' as $$
declare entry record; original text; label text; new_parent uuid; suffix int; before_bytes bigint;
begin
  perform cloud_private.lock_owner(subject);
  if administrator then
    select committed_bytes into before_bytes from cloud_private.usage where user_id=subject;
  end if;
  for entry in with recursive tree as (
    select id,trash_group,0 depth from public.cloud_items
      where owner_id=subject and id=any(roots) and trashed_at is not null
    union all select c.id,c.trash_group,t.depth+1 from public.cloud_items c join tree t on c.parent_id=t.id
      where c.owner_id=subject and c.trashed_at is not null and c.trash_group=t.trash_group
  ) select id,max(depth) depth from tree group by id order by max(depth),id loop
    if not exists(select from cloud_private.library_purges q where q.item_id=entry.id and q.owner_id=subject
        and q.purge_at>statement_timestamp() and (administrator or q.deleted_at is null))
      or exists(select from public.cloud_objects where item_id=entry.id and deleting_at is not null)
      then raise exception 'Recovery unavailable' using errcode='22023'; end if;
    select i.name,p.id into original,new_parent from public.cloud_items i
      left join public.cloud_items p on p.id=i.parent_id and p.trashed_at is null where i.id=entry.id;
    label:=original; suffix:=0;
    while exists(select from public.cloud_items i where i.owner_id=subject and i.parent_id is not distinct from new_parent
        and i.trashed_at is null and lower(i.name)=lower(label)) loop
      suffix:=suffix+1; label:=left(original,230)||' (restored '||suffix||')';
    end loop;
    update public.cloud_items set name=label,parent_id=new_parent,trashed_at=null,trash_group=null where id=entry.id;
  end loop;
  -- Roll back the whole subtree when restoring would exceed available space.
  if administrator and exists(select from cloud_private.usage where user_id=subject
      and committed_bytes>before_bytes and over_limit) then
    raise exception 'Not enough available storage to restore these items' using errcode='22023';
  end if;
end $$;

commit;
