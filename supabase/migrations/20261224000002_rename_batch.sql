begin;
create function public.cloud_rename_batch(ids uuid[],labels text[]) returns void
language plpgsql security invoker set search_path='' as $$
begin
  if not coalesce(cloud_private.session_allowed(),false)
    or coalesce(cardinality(ids),0) not between 1 and 500
    or cardinality(ids) is distinct from cardinality(labels)
    or (select count(distinct id) from unnest(ids) id)<>cardinality(ids)
    then raise exception 'Invalid batch'; end if;
  for n in 1..cardinality(ids) loop
    perform public.cloud_manage('rename',array[ids[n]],null,labels[n]);
  end loop;
end $$;
revoke all on function public.cloud_rename_batch(uuid[],text[]) from public,anon;
grant execute on function public.cloud_rename_batch(uuid[],text[]) to authenticated;
commit;
