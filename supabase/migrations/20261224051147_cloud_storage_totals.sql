-- Home needs six byte totals, not a paginated copy of the user's library.
-- Use the caller's RLS policies for both session validation and file visibility.
create function public.cloud_storage_totals()
returns table(image bigint, video bigint, document bigint, audio bigint, other bigint, trash bigint)
language sql stable security invoker set search_path = '' as $$
  with recursive hidden(id) as (
    select i.id from public.cloud_items i
    where i.owner_id=(select auth.uid()) and i.trashed_at is not null
    union
    select i.id from public.cloud_items i join hidden h on h.id=i.parent_id
    where i.owner_id=(select auth.uid())
  ), classified as (
    select i.size_bytes, case
      when h.id is not null then 'trash'
      when i.kind<>'other' then i.kind
      -- Match kindFromName for legacy files without a specific kind.
      when lower(i.name) ~ '(^|[.])(jpg|jpeg|png|webp|heic|gif)$' then 'image'
      when lower(i.name) ~ '(^|[.])(mp4|mov|mkv|webm)$' then 'video'
      when lower(i.name) ~ '(^|[.])(mp3|wav|ogg|m4a)$' then 'audio'
      when lower(i.name) ~ '(^|[.])(pdf|txt|csv|doc|docx|pptx|xlsx)$' then 'document'
      else 'other' end as category
    from public.cloud_items i left join hidden h on h.id=i.id
    where i.owner_id=(select auth.uid()) and i.kind<>'folder'
  ), totals as (
    select category,sum(size_bytes)::bigint as bytes from classified group by category
  )
  select coalesce(max(bytes) filter(where category='image'),0),
         coalesce(max(bytes) filter(where category='video'),0),
         coalesce(max(bytes) filter(where category='document'),0),
         coalesce(max(bytes) filter(where category='audio'),0),
         coalesce(max(bytes) filter(where category='other'),0),
         coalesce(max(bytes) filter(where category='trash'),0)
  from totals
  having exists(select from public.cloud_profiles where user_id=(select auth.uid()))
$$;
revoke all on function public.cloud_storage_totals() from public,anon,service_role;
grant execute on function public.cloud_storage_totals() to authenticated;
