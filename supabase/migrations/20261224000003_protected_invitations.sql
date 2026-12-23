begin;
create extension if not exists pgcrypto with schema extensions;
create table cloud_private.protected_invites(
 id uuid primary key default gen_random_uuid(),
 owner uuid not null references auth.users(id) on delete cascade,
 resource uuid not null references public.cloud_items(id) on delete cascade,
 recipient uuid not null references auth.users(id) on delete cascade,
 password_hash text not null,
 expires timestamptz not null,
 failures int not null default 0,
 unique(owner,resource,recipient)
);
alter table cloud_private.protected_invites enable row level security;
revoke all on cloud_private.protected_invites from public,anon,authenticated,service_role;

create function public.cloud_invite(target uuid,person uuid,passphrase text,deadline timestamptz)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); ticket uuid;
begin
 if actor is null or not coalesce(cloud_private.session_allowed(),false) then raise insufficient_privilege; end if;
 perform cloud_private.lock_owner(actor);
 if not exists(select from public.cloud_items where owner_id=actor and id=target and trashed_at is null)
 or person=actor or not exists(select from auth.users where id=person and email_confirmed_at is not null and (banned_until is null or banned_until<=now()))
 or deadline is null or deadline<=now() or deadline>now()+interval '30 days'
 or coalesce(length(btrim(passphrase)),0)<12 or octet_length(passphrase)>72
 or exists(select from public.cloud_shares where item_id=target and recipient_id=person and owner_id=actor)
 then raise exception 'Use a new recipient, a 12 to 72 byte password and an expiry within 30 days.'; end if;
 delete from cloud_private.protected_invites where owner=actor and (expires<=now() or (resource=target and recipient=person));
 insert into cloud_private.protected_invites(owner,resource,recipient,password_hash,expires)
 values(actor,target,person,extensions.crypt(passphrase,extensions.gen_salt('bf',11)),deadline) returning id into ticket;
 return ticket;
end $$;

create function public.cloud_accept_invite(ticket uuid,passphrase text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); inv cloud_private.protected_invites; issuer uuid;
begin
 if actor is null or not coalesce(cloud_private.session_allowed(),false) then raise insufficient_privilege; end if;
 select owner into issuer from cloud_private.protected_invites where id=ticket and recipient=actor;
 if issuer is null then return null; end if;
 perform cloud_private.lock_owner(issuer);
 select * into inv from cloud_private.protected_invites where id=ticket and recipient=actor and failures<5 and expires>clock_timestamp() for update;
 if not found then return null; end if;
 if passphrase is null or octet_length(passphrase)>72 or extensions.crypt(passphrase,inv.password_hash) is distinct from inv.password_hash then
   update cloud_private.protected_invites set failures=failures+1 where id=ticket;
   return null;
 end if;
 if not exists(select from public.cloud_items i where i.owner_id=inv.owner and i.id=inv.resource and i.trashed_at is null) then return null; end if;
 insert into public.cloud_shares(owner_id,item_id,recipient_id,permission,expires_at,updated_at)
 values(inv.owner,inv.resource,actor,'viewer',inv.expires,clock_timestamp()) on conflict do nothing;
 if not found then return null; end if;
 delete from cloud_private.protected_invites where id=ticket;
 return inv.resource;
end $$;

create function public.cloud_cancel_invites(target uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not coalesce(cloud_private.session_allowed(),false) then raise insufficient_privilege; end if;
 perform cloud_private.lock_owner(auth.uid());
 delete from cloud_private.protected_invites where owner=auth.uid() and resource=target;
end $$;
create function cloud_private.expire_invites() returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from cloud_private.protected_invites where resource=new.id;
 return new;
end $$;
create trigger trash_invites after update of trashed_at on public.cloud_items for each row when (new.trashed_at is not null) execute function cloud_private.expire_invites();
revoke all on function cloud_private.expire_invites() from public,anon,authenticated;
revoke all on function public.cloud_invite(uuid,uuid,text,timestamptz),public.cloud_accept_invite(uuid,text),public.cloud_cancel_invites(uuid) from public,anon,service_role;
grant execute on function public.cloud_invite(uuid,uuid,text,timestamptz),public.cloud_accept_invite(uuid,text),public.cloud_cancel_invites(uuid) to authenticated;
-- Direct grants invalidate earlier invitations, including after later revocation.
create function cloud_private.clear_granted_invites() returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from cloud_private.protected_invites where resource=new.item_id and recipient=new.recipient_id and owner=new.owner_id;
 return new;
end $$;
create trigger clear_granted_invites after insert on public.cloud_shares for each row execute function cloud_private.clear_granted_invites();
revoke all on function cloud_private.clear_granted_invites() from public,anon,authenticated;
commit;
