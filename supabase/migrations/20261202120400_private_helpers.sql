-- Les helpers appelés par les policies ne doivent pas être joignables via /rest/v1/rpc :
-- on les range dans un schéma que l'API n'expose pas. Les policies les référencent par OID
-- et suivent le déplacement ; authenticated garde EXECUTE (évaluation des policies).
-- (can_give et invite_code_digest restent dans public : EXECUTE y est déjà retiré à anon et authenticated.)
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

alter function public.event_revealed(uuid) set schema private;
alter function public.can_read_video(text) set schema private;

-- Index des clés étrangères (suppressions en cascade depuis profiles et participants).
create index assignments_giver_id_idx on public.assignments (giver_id);
create index assignments_receiver_id_idx on public.assignments (receiver_id);
create index exclusions_receiver_idx on public.exclusions (event_id, receiver_id);
