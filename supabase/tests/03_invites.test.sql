-- Tests des inscriptions ouvertes ou closes (events.invites_open) et du parcours retardataire :
-- inscription par le lien après le tirage, validation, insertion par admin_add_latecomer.
-- Lancement : npm run test:db. Transaction annulée à la fin : aucune donnée ne reste.
begin;

create temp table test_results (n serial primary key, ok boolean not null, test text not null);
grant select, insert on pg_temp.test_results to public;
grant usage on sequence pg_temp.test_results_n_seq to public;

create function pg_temp.login(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

select set_config('tests.owner_role', current_user, true);
create function pg_temp.as_owner() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', current_setting('tests.owner_role'), true);
end $$;

create function pg_temp.as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
end $$;

create function pg_temp.check(p_ok boolean, p_test text) returns void language sql as $$
  insert into pg_temp.test_results (ok, test) values (coalesce(p_ok, false), p_test)
$$;

create function pg_temp.throws(p_sql text, p_state text, p_test text) returns void language plpgsql as $$
begin
  execute p_sql;
  perform pg_temp.check(false, p_test || ' [aucune erreur]');
exception when others then
  perform pg_temp.check(sqlstate = p_state,
    p_test || case when sqlstate = p_state then '' else ' [' || sqlstate || ' ' || sqlerrm || ']' end);
end $$;

create function pg_temp.lives(p_sql text, p_test text) returns void language plpgsql as $$
begin
  execute p_sql;
  perform pg_temp.check(true, p_test);
exception when others then
  perform pg_temp.check(false, p_test || ' [' || sqlstate || ' ' || sqlerrm || ']');
end $$;

grant execute on function pg_temp.login(uuid), pg_temp.as_anon(), pg_temp.as_owner(), pg_temp.check(boolean, text),
  pg_temp.throws(text, text, text), pg_temp.lives(text, text) to public;

-- Données ------------------------------------------------------------------------------
-- E1 : tiré (Bruno -> Chloé -> David -> Bruno), inscriptions encore ouvertes.
-- E2 : ouvert mais inscriptions closes. Alice : admin. Gaspard : retardataire de E1.
insert into public.events (id, title, invite_code_hash) values
  ('00000000-0000-4000-a000-0000000000e1', 'Noël test', public.invite_code_digest('NOEL-TEST-CODE-2026')),
  ('00000000-0000-4000-a000-0000000000e2', 'Autre Noël', public.invite_code_digest('NOEL-AUTRE-CODE-2026'));
update public.events set invites_open = false where id = '00000000-0000-4000-a000-0000000000e2';
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-a000-00000000000a', 'alice@example.test', '{"display_name":"Alice"}'),
  ('00000000-0000-4000-a000-00000000000b', 'bruno@example.test', '{"display_name":"Bruno"}'),
  ('00000000-0000-4000-a000-00000000000c', 'chloe@example.test', '{"display_name":"Chloé"}'),
  ('00000000-0000-4000-a000-00000000000d', 'david@example.test', '{"display_name":"David"}'),
  ('00000000-0000-4000-a000-000000000010', 'gaspard@example.test', '{"display_name":"Gaspard"}');
update public.profiles set is_admin = true where id = '00000000-0000-4000-a000-00000000000a';
insert into public.participants (event_id, user_id, approved)
select '00000000-0000-4000-a000-0000000000e1', u, true from unnest(array[
  '00000000-0000-4000-a000-00000000000b', '00000000-0000-4000-a000-00000000000c',
  '00000000-0000-4000-a000-00000000000d']::uuid[]) u;
update public.events set status = 'drawn', draw_version = 1 where id = '00000000-0000-4000-a000-0000000000e1';
insert into public.assignments (event_id, version, giver_id, receiver_id) values
  ('00000000-0000-4000-a000-0000000000e1', 1, '00000000-0000-4000-a000-00000000000b', '00000000-0000-4000-a000-00000000000c'),
  ('00000000-0000-4000-a000-0000000000e1', 1, '00000000-0000-4000-a000-00000000000c', '00000000-0000-4000-a000-00000000000d'),
  ('00000000-0000-4000-a000-0000000000e1', 1, '00000000-0000-4000-a000-00000000000d', '00000000-0000-4000-a000-00000000000b');

-- Aperçu anonyme -----------------------------------------------------------------------
select pg_temp.as_anon();
select pg_temp.check((select count(*) from public.invite_preview('NOEL-TEST-CODE-2026')) = 1,
  'anon : invite_preview visible après le tirage si les inscriptions restent ouvertes');
select pg_temp.check((select count(*) from public.invite_preview('NOEL-AUTRE-CODE-2026')) = 0,
  'anon : invite_preview muet si les inscriptions sont closes');

-- Inscription d'un nouveau compte avec le code d'un événement fermé : profil créé, aucune participation.
select pg_temp.as_owner();
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-a000-000000000011', 'hugo@example.test', '{"display_name":"Hugo","invite_code":"NOEL-AUTRE-CODE-2026"}');
select pg_temp.check(
  (select count(*) from public.profiles where id = '00000000-0000-4000-a000-000000000011') = 1
  and (select count(*) from public.participants where user_id = '00000000-0000-4000-a000-000000000011') = 0,
  'inscription avec le code d''un événement fermé : compte créé, sans participation');

-- Retardataire : rejoint E1 après le tirage, en attente de validation.
select pg_temp.login('00000000-0000-4000-a000-000000000010');
select pg_temp.throws($$select public.join_event('NOEL-AUTRE-CODE-2026')$$, '22023',
  'Gaspard : join_event refusé si les inscriptions sont closes');
select pg_temp.check(public.join_event('NOEL-TEST-CODE-2026') = '00000000-0000-4000-a000-0000000000e1',
  'Gaspard : join_event accepté après le tirage');
select pg_temp.check((select approved from public.participants
  where event_id = '00000000-0000-4000-a000-0000000000e1' and user_id = '00000000-0000-4000-a000-000000000010') = false,
  'Gaspard : inscrit en attente de validation');
select pg_temp.check((select count(*) from public.my_assignment('00000000-0000-4000-a000-0000000000e1')) = 0,
  'Gaspard : aucun destinataire tant qu''il n''est pas inséré');

-- Un participant ne peut pas fermer les inscriptions (mise à jour filtrée par la RLS).
select pg_temp.login('00000000-0000-4000-a000-00000000000b');
update public.events set invites_open = false where id = '00000000-0000-4000-a000-0000000000e1';
select pg_temp.as_owner();
select pg_temp.check((select invites_open from public.events where id = '00000000-0000-4000-a000-0000000000e1'),
  'Bruno : ne peut pas fermer les inscriptions');

-- L'admin valide Gaspard et l'insère dans le tirage sans toucher aux autres arcs.
select pg_temp.login('00000000-0000-4000-a000-00000000000a');
update public.participants set approved = true
where event_id = '00000000-0000-4000-a000-0000000000e1' and user_id = '00000000-0000-4000-a000-000000000010';
select pg_temp.check((select unassigned_user_ids = array['00000000-0000-4000-a000-000000000010']::uuid[]
  from public.draw_progress('00000000-0000-4000-a000-0000000000e1')),
  'admin : draw_progress signale le retardataire');
select pg_temp.lives($$select public.admin_add_latecomer('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-000000000010')$$,
  'admin : admin_add_latecomer insère Gaspard');
select pg_temp.check((select assigned_count = 4 and cardinality(unassigned_user_ids) = 0
  from public.draw_progress('00000000-0000-4000-a000-0000000000e1')),
  'admin : 4 arcs, plus aucun retardataire');
select pg_temp.as_owner();
select pg_temp.check((select count(*) from public.assignments a
  join (values ('00000000-0000-4000-a000-00000000000b'::uuid, '00000000-0000-4000-a000-00000000000c'::uuid),
               ('00000000-0000-4000-a000-00000000000c', '00000000-0000-4000-a000-00000000000d'),
               ('00000000-0000-4000-a000-00000000000d', '00000000-0000-4000-a000-00000000000b')) o (g, r)
    on a.giver_id = o.g and a.receiver_id = o.r
  where a.event_id = '00000000-0000-4000-a000-0000000000e1' and a.version = 1) = 2,
  'retardataire : un seul arc d''origine modifié');

-- L'admin ferme les inscriptions de E1 : plus de nouvel inscrit.
select pg_temp.login('00000000-0000-4000-a000-00000000000a');
update public.events set invites_open = false where id = '00000000-0000-4000-a000-0000000000e1';
select pg_temp.login('00000000-0000-4000-a000-000000000011');
select pg_temp.throws($$select public.join_event('NOEL-TEST-CODE-2026')$$, '22023',
  'Hugo : join_event refusé une fois les inscriptions fermées par l''admin');

-- Le statut locked ferme toujours les inscriptions.
select pg_temp.as_owner();
update public.events set invites_open = true, status = 'locked' where id = '00000000-0000-4000-a000-0000000000e2';
select pg_temp.as_anon();
select pg_temp.check((select count(*) from public.invite_preview('NOEL-AUTRE-CODE-2026')) = 0,
  'anon : invite_preview muet si l''événement est verrouillé');

-- Résultats ---------------------------------------------------------------------------------
select pg_temp.as_owner();
select n, case when ok then 'ok' else 'ECHEC' end as resultat, test
from pg_temp.test_results order by n;
rollback;
