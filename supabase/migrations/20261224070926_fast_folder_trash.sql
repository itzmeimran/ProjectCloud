-- A new file has no children. cloud_tree has already locked the owner
-- and checked the chain of live parent folders before this AFTER trigger.
create or replace function cloud_private.check_bucket_path() returns trigger
language plpgsql security definer set search_path='' as $$
declare path_bytes bigint;
begin
  if (new.parent_id is null and lower(new.name)='.projectcloud') or new.name='.bzEmpty'
     or new.name ~ '[[:cntrl:]]' then raise exception 'Unsupported storage name'; end if;

  -- Trashed items get a fixed-length internal path, independent of their names.
  if new.trashed_at is not null then return null; end if;
  if new.kind<>'folder' then
    path_bytes:=octet_length(new.owner_id::text)+1+octet_length(new.name);
    if new.parent_id is not null then
      with recursive ancestors(parent_id,bytes) as (
        select i.parent_id,1+octet_length(i.name) from public.cloud_items i
          where i.owner_id=new.owner_id and i.id=new.parent_id
        union all
        select i.parent_id,1+octet_length(i.name) from ancestors a
          join public.cloud_items i on i.id=a.parent_id and i.owner_id=new.owner_id
      ) select path_bytes+coalesce(sum(bytes),0) into path_bytes from ancestors;
    end if;
    if path_bytes>1024 then raise exception 'Folder path exceeds 1024 bytes'; end if;
    return null;
  end if;

  -- Moves, restores and folder changes can change every descendant path.
  if exists(with recursive children(id) as (
    select new.id union all select c.id from children p join public.cloud_items c on c.parent_id=p.id
  ) select from children c join cloud_private.bucket_paths b on b.id=c.id where octet_length(b.destination)>1024)
    then raise exception 'Folder path exceeds 1024 bytes'; end if;
  return null;
end $$;
