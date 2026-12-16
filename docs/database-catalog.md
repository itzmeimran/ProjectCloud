# ProjectCloud live catalog · 16 December 2026

Read-only inventory. These fragments are evidence, not executable SQL. Column ACLs appear inline, followed by constraints, indexes, relation ACL and policy name, command, roles, USING and WITH CHECK where present. All eight relations have RLS enabled and all constraints are validated.

## cloud_item_state

```sql
user_id uuid NOT NULL
item_id uuid NOT NULL
favorite boolean NOT NULL DEFAULT false
accessed_at timestamp with time zone

cloud_item_state_pkey PRIMARY KEY (user_id, item_id)
cloud_item_state_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
cloud_item_state_item_id_fkey FOREIGN KEY (item_id) REFERENCES cloud_items(id) ON DELETE CASCADE

CREATE UNIQUE INDEX cloud_item_state_pkey ON public.cloud_item_state USING btree (user_id, item_id)
CREATE INDEX cloud_state_item ON public.cloud_item_state USING btree (item_id)
CREATE INDEX cloud_recent ON public.cloud_item_state USING btree (user_id, accessed_at DESC) WHERE (accessed_at IS NOT NULL)
-- {postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres,authenticated=arwd/postgres}
own_state ALL {authenticated} (user_id = ( SELECT auth.uid() AS uid)) ((user_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM cloud_items i
  WHERE ((i.id = cloud_item_state.item_id) AND (i.owner_id = ( SELECT auth.uid() AS uid))))))
```

## cloud_items

```sql
id uuid NOT NULL DEFAULT gen_random_uuid()
owner_id uuid NOT NULL
parent_id uuid
name text NOT NULL
kind text NOT NULL
size_bytes bigint NOT NULL DEFAULT 0
mime_type text
created_at timestamp with time zone NOT NULL DEFAULT now()
modified_at timestamp with time zone NOT NULL DEFAULT now()
trashed_at timestamp with time zone

cloud_items_name_check CHECK (((name = btrim(name)) AND ((length(name) >= 1) AND (length(name) <= 255)) AND (name <> ALL (ARRAY['.'::text, '..'::text])) AND (strpos(name, '/'::text) = 0) AND (strpos(name, chr(92)) = 0)))
cloud_items_kind_check CHECK ((kind = ANY (ARRAY['folder'::text, 'document'::text, 'image'::text, 'video'::text, 'audio'::text, 'other'::text])))
cloud_items_size_bytes_check CHECK ((size_bytes >= 0))
cloud_items_check CHECK ((parent_id IS DISTINCT FROM id))
cloud_items_check1 CHECK (((kind <> 'folder'::text) OR ((size_bytes = 0) AND (mime_type IS NULL))))
cloud_items_pkey PRIMARY KEY (id)
cloud_items_owner_id_id_key UNIQUE (owner_id, id)
cloud_items_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE
cloud_items_owner_id_parent_id_fkey FOREIGN KEY (owner_id, parent_id) REFERENCES cloud_items(owner_id, id) ON DELETE CASCADE

CREATE UNIQUE INDEX cloud_items_pkey ON public.cloud_items USING btree (id)
CREATE UNIQUE INDEX cloud_items_owner_id_id_key ON public.cloud_items USING btree (owner_id, id)
CREATE UNIQUE INDEX cloud_sibling_name ON public.cloud_items USING btree (owner_id, parent_id, lower(name)) NULLS NOT DISTINCT WHERE (trashed_at IS NULL)
CREATE INDEX cloud_children ON public.cloud_items USING btree (owner_id, parent_id, modified_at DESC)
CREATE INDEX cloud_trash ON public.cloud_items USING btree (owner_id, trashed_at DESC) WHERE (trashed_at IS NOT NULL)
-- {postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres,authenticated=r/postgres}
own_items SELECT {authenticated} (owner_id = ( SELECT auth.uid() AS uid)) 
```

## cloud_notifications

```sql
id uuid NOT NULL DEFAULT gen_random_uuid()
user_id uuid NOT NULL
message text NOT NULL
created_at timestamp with time zone NOT NULL DEFAULT now()
read_at timestamp with time zone -- {authenticated=w/postgres}

cloud_notifications_message_check CHECK (((length(message) >= 1) AND (length(message) <= 1000)))
cloud_notifications_pkey PRIMARY KEY (id)
cloud_notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE

CREATE UNIQUE INDEX cloud_notifications_pkey ON public.cloud_notifications USING btree (id)
CREATE INDEX cloud_inbox ON public.cloud_notifications USING btree (user_id, created_at DESC)
-- {postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres,authenticated=r/postgres}
own_inbox ALL {authenticated} (user_id = ( SELECT auth.uid() AS uid)) (user_id = ( SELECT auth.uid() AS uid))
```

## cloud_objects

```sql
item_id uuid NOT NULL
provider text NOT NULL
object_key text NOT NULL

cloud_objects_item_id_fkey FOREIGN KEY (item_id) REFERENCES cloud_items(id) ON DELETE CASCADE
cloud_objects_provider_object_key_key UNIQUE (provider, object_key)
cloud_objects_pkey PRIMARY KEY (item_id)

CREATE UNIQUE INDEX cloud_objects_pkey ON public.cloud_objects USING btree (item_id)
CREATE UNIQUE INDEX cloud_objects_provider_object_key_key ON public.cloud_objects USING btree (provider, object_key)
-- {postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres}

```

## cloud_preferences

```sql
user_id uuid NOT NULL
theme text NOT NULL DEFAULT 'system'::text
layout text NOT NULL DEFAULT 'list'::text
locale text NOT NULL DEFAULT 'en'::text
wifi_only boolean NOT NULL DEFAULT true
auto_backup boolean NOT NULL DEFAULT false
include_videos boolean NOT NULL DEFAULT false
notify_uploads boolean NOT NULL DEFAULT true
notify_shares boolean NOT NULL DEFAULT true
notify_storage boolean NOT NULL DEFAULT true

cloud_preferences_theme_check CHECK ((theme = ANY (ARRAY['system'::text, 'light'::text, 'dark'::text])))
cloud_preferences_layout_check CHECK ((layout = ANY (ARRAY['list'::text, 'grid'::text])))
cloud_preferences_pkey PRIMARY KEY (user_id)
cloud_preferences_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE

CREATE UNIQUE INDEX cloud_preferences_pkey ON public.cloud_preferences USING btree (user_id)
-- {postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres,authenticated=arw/postgres}
own_preferences ALL {authenticated} (user_id = ( SELECT auth.uid() AS uid)) (user_id = ( SELECT auth.uid() AS uid))
```

## cloud_profiles

```sql
user_id uuid NOT NULL -- {authenticated=a/postgres}
display_name text NOT NULL -- {authenticated=aw/postgres}
quota_bytes bigint NOT NULL DEFAULT '100000000000'::bigint
created_at timestamp with time zone NOT NULL DEFAULT now()

cloud_profiles_display_name_check CHECK (((length(btrim(display_name)) >= 1) AND (length(btrim(display_name)) <= 80)))
cloud_profiles_quota_bytes_check CHECK ((quota_bytes >= 0))
cloud_profiles_pkey PRIMARY KEY (user_id)
cloud_profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE

CREATE UNIQUE INDEX cloud_profiles_pkey ON public.cloud_profiles USING btree (user_id)
-- {postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres,authenticated=r/postgres}
own_profile ALL {authenticated} (user_id = ( SELECT auth.uid() AS uid)) (user_id = ( SELECT auth.uid() AS uid))
```

## cloud_shares

```sql
owner_id uuid NOT NULL
item_id uuid NOT NULL
recipient_id uuid NOT NULL
permission text NOT NULL
expires_at timestamp with time zone
created_at timestamp with time zone NOT NULL DEFAULT now()

cloud_shares_permission_check CHECK ((permission = ANY (ARRAY['viewer'::text, 'editor'::text])))
cloud_shares_check CHECK ((owner_id <> recipient_id))
cloud_shares_pkey PRIMARY KEY (owner_id, item_id, recipient_id)
cloud_shares_recipient_id_fkey FOREIGN KEY (recipient_id) REFERENCES auth.users(id) ON DELETE CASCADE
cloud_shares_owner_id_item_id_fkey FOREIGN KEY (owner_id, item_id) REFERENCES cloud_items(owner_id, id) ON DELETE CASCADE

CREATE UNIQUE INDEX cloud_shares_pkey ON public.cloud_shares USING btree (owner_id, item_id, recipient_id)
CREATE INDEX cloud_received ON public.cloud_shares USING btree (recipient_id, item_id)
-- {postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres,authenticated=r/postgres}
visible_grants SELECT {authenticated} ((owner_id = ( SELECT auth.uid() AS uid)) OR ((recipient_id = ( SELECT auth.uid() AS uid)) AND ((expires_at IS NULL) OR (expires_at > now())))) 
```

## cloud_transfers

```sql
id uuid NOT NULL DEFAULT gen_random_uuid()
user_id uuid NOT NULL
item_id uuid
direction text NOT NULL
status text NOT NULL
total_bytes bigint NOT NULL
transferred_bytes bigint NOT NULL DEFAULT 0
created_at timestamp with time zone NOT NULL DEFAULT now()

cloud_transfers_direction_check CHECK ((direction = ANY (ARRAY['upload'::text, 'download'::text])))
cloud_transfers_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'running'::text, 'paused'::text, 'complete'::text, 'failed'::text, 'cancelled'::text])))
cloud_transfers_total_bytes_check CHECK ((total_bytes >= 0))
cloud_transfers_check CHECK (((transferred_bytes >= 0) AND (transferred_bytes <= total_bytes)))
cloud_transfers_check1 CHECK (((status <> 'complete'::text) OR (transferred_bytes = total_bytes)))
cloud_transfers_pkey PRIMARY KEY (id)
cloud_transfers_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
cloud_transfers_item_id_fkey FOREIGN KEY (item_id) REFERENCES cloud_items(id) ON DELETE SET NULL

CREATE UNIQUE INDEX cloud_transfers_pkey ON public.cloud_transfers USING btree (id)
CREATE INDEX cloud_job_user ON public.cloud_transfers USING btree (user_id, created_at DESC)
CREATE INDEX cloud_job_item ON public.cloud_transfers USING btree (item_id)
-- {postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres,authenticated=r/postgres}
own_transfers SELECT {authenticated} (user_id = ( SELECT auth.uid() AS uid)) 
```
