-- Tests de admin_save_draw (enregistrement du tirage calculé dans le navigateur de l'admin)
-- et de admin_add_latecomer (retardataire), en SQL pur, sans pgTAP.
-- Lancement : npx supabase db query --remote -f supabase/tests/02_admin_save_draw.test.sql
-- Transaction annulée à la fin : aucune donnée ne reste. Résultat : une ligne par test.
begin;

-- Helpers (schéma pg_temp, disparaissent avec la transaction) ------------------------
create temp table test_results (n serial primary key, ok boolean not null, test text not null);
grant select, insert on pg_temp.test_results to public;
grant usage on sequence pg_temp.test_results_n_seq to public;

create function pg_temp.login(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

-- Rôle de départ (postgres en général), pour revenir aux droits du propriétaire.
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

-- Nombre de lignes visibles, ou -1 si l'accès est refusé (42501).
create function pg_temp.n(p_sql text) returns bigint language plpgsql as $$
declare v bigint;
begin
  execute 'select count(*) from (' || p_sql || ') s' into v;
  return v;
exception when insufficient_privilege then
  return -1;
end $$;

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
  pg_temp.n(text), pg_temp.throws(text, text, text), pg_temp.lives(text, text) to public;

-- Données ------------------------------------------------------------------------------
-- Alice : admin (non participante ici). Bruno et Chloé : même foyer (casse et espaces
-- différents). Exclusion : Emma ne doit pas offrir à Bruno. Fanny : non approuvée.
-- Gaspard et Hugo : retardataires.
insert into public.events (id, title) values ('00000000-0000-4000-a000-0000000000e1', 'Noël test');
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-a000-00000000000a', 'alice@example.test', '{"display_name":"Alice"}'),
  ('00000000-0000-4000-a000-00000000000b', 'bruno@example.test', '{"display_name":"Bruno"}'),
  ('00000000-0000-4000-a000-00000000000c', 'chloe@example.test', '{"display_name":"Chloé"}'),
  ('00000000-0000-4000-a000-00000000000d', 'david@example.test', '{"display_name":"David"}'),
  ('00000000-0000-4000-a000-00000000000e', 'emma@example.test', '{"display_name":"Emma"}'),
  ('00000000-0000-4000-a000-00000000000f', 'fanny@example.test', '{"display_name":"Fanny"}'),
  ('00000000-0000-4000-a000-000000000010', 'gaspard@example.test', '{"display_name":"Gaspard"}'),
  ('00000000-0000-4000-a000-000000000011', 'hugo@example.test', '{"display_name":"Hugo"}');
update public.profiles set is_admin = true where id = '00000000-0000-4000-a000-00000000000a';
insert into public.participants (event_id, user_id, household, approved) values
  ('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-00000000000b', 'Famille Martin', true),
  ('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-00000000000c', ' famille martin', true),
  ('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-00000000000d', null, true),
  ('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-00000000000e', '', true),
  ('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-00000000000f', null, false);
insert into public.exclusions (event_id, giver_id, receiver_id) values
  ('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-00000000000e', '00000000-0000-4000-a000-00000000000b');

-- Tirages proposés (b, c, d, e, f = Bruno, Chloé, David, Emma, Fanny) ----------------------
create function pg_temp.pairs(p text) returns jsonb language sql immutable as $$
  -- 'b>e c>d' -> [{"giver_id": ..b, "receiver_id": ..e}, {"giver_id": ..c, ...}]
  select coalesce(jsonb_agg(jsonb_build_object(
    'giver_id', ('00000000-0000-4000-a000-00000000000' || split_part(x, '>', 1))::uuid,
    'receiver_id', ('00000000-0000-4000-a000-00000000000' || split_part(x, '>', 2))::uuid)), '[]')
  from unnest(string_to_array(p, ' ')) x
$$;
grant execute on function pg_temp.pairs(text) to public;

-- Refus ----------------------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-a000-00000000000b');
select pg_temp.throws($$select public.admin_save_draw('00000000-0000-4000-a000-0000000000e1', pg_temp.pairs('b>e e>c c>d d>b'))$$,
  '42501', 'admin_save_draw : refusé à un participant non admin');
select pg_temp.as_anon();
select pg_temp.throws($$select public.admin_save_draw('00000000-0000-4000-a000-0000000000e1', pg_temp.pairs('b>e e>c c>d d>b'))$$,
  '42501', 'admin_save_draw : refusé à anon');

select pg_temp.login('00000000-0000-4000-a000-00000000000a');
select pg_temp.throws($$select public.admin_save_draw('00000000-0000-4000-a000-0000000000e1', pg_temp.pairs('b>d c>e d>c e>b'))$$,
  '22023', 'admin_save_draw : refusé si une exclusion n''est pas respectée (Emma -> Bruno)');
select pg_temp.throws($$select public.admin_save_draw('00000000-0000-4000-a000-0000000000e1', pg_temp.pairs('b>c c>e e>d d>b'))$$,
  '22023', 'admin_save_draw : refusé si deux membres d''un foyer se tirent (Bruno -> Chloé)');
select pg_temp.throws($$select public.admin_save_draw('00000000-0000-4000-a000-0000000000e1', pg_temp.pairs('b>b c>d d>e e>c'))$$,
  '22023', 'admin_save_draw : refusé si quelqu''un se tire lui-même');
select pg_temp.throws($$select public.admin_save_draw('00000000-0000-4000-a000-0000000000e1', pg_temp.pairs('b>e c>e d>b e>c'))$$,
  '22023', 'admin_save_draw : refusé si quelqu''un reçoit deux fois');
select pg_temp.throws($$select public.admin_save_draw('00000000-0000-4000-a000-0000000000e1', pg_temp.pairs('b>e e>c c>d'))$$,
  '22023', 'admin_save_draw : refusé s''il manque un participant');
select pg_temp.throws($$select public.admin_save_draw('00000000-0000-4000-a000-0000000000e1', pg_temp.pairs('b>e e>c c>d d>f'))$$,
  '22023', 'admin_save_draw : refusé avec un participant non approuvé');
select pg_temp.throws($$select public.admin_save_draw('00000000-0000-4000-a000-0000000000e1', '{"b":"e"}')$$,
  '22023', 'admin_save_draw : refusé si pairs n''est pas un tableau');

select pg_temp.as_owner();
select pg_temp.check(
  (select status = 'open' and draw_version = 0 from public.events where id = '00000000-0000-4000-a000-0000000000e1')
  and not exists (select 1 from public.assignments),
  'admin_save_draw : les tirages refusés ne laissent aucune trace');

-- Succès ---------------------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-a000-00000000000a');
select pg_temp.check(
  public.admin_save_draw('00000000-0000-4000-a000-0000000000e1', pg_temp.pairs('b>e e>c c>d d>b')) = 1,
  'admin_save_draw : tirage valide enregistré en version 1');
select pg_temp.as_owner();
select pg_temp.check(
  (select status = 'drawn' and draw_version = 1 from public.events where id = '00000000-0000-4000-a000-0000000000e1')
  and (select count(*) = 4 and count(opened_at) = 0 from public.assignments where version = 1),
  'admin_save_draw : statut drawn, 4 paires, opened_at à null');
select pg_temp.login('00000000-0000-4000-a000-00000000000b');
select pg_temp.check(
  (select receiver_name from public.my_assignment('00000000-0000-4000-a000-0000000000e1')) = 'Emma',
  'après le tirage : Bruno reçoit Emma via my_assignment');
select pg_temp.check(public.mark_opened('00000000-0000-4000-a000-0000000000e1') is not null, 'Bruno ouvre son cadeau (v1)');

-- Relance : nouvelle version, opened_at remis à null.
select pg_temp.login('00000000-0000-4000-a000-00000000000a');
select pg_temp.check(
  (select opened_count from public.draw_progress('00000000-0000-4000-a000-0000000000e1')) = 1,
  'draw_progress : 1 cadeau ouvert avant la relance');
select pg_temp.check(
  public.admin_save_draw('00000000-0000-4000-a000-0000000000e1', pg_temp.pairs('b>d d>b c>e e>c')) = 2,
  'admin_save_draw : relance enregistrée en version 2');
select pg_temp.check(
  (select opened_count = 0 and assigned_count = 4 and current_version = 2
     from public.draw_progress('00000000-0000-4000-a000-0000000000e1')),
  'draw_progress : relance -> 0 ouvert, 4 paires en version 2');
select pg_temp.login('00000000-0000-4000-a000-00000000000b');
select pg_temp.check(
  (select receiver_name = 'David' and opened_at is null
     from public.my_assignment('00000000-0000-4000-a000-0000000000e1')),
  'après la relance : Bruno reçoit David, cadeau à rouvrir');
select pg_temp.check(public.mark_opened('00000000-0000-4000-a000-0000000000e1') is not null, 'Bruno ouvre son cadeau (v2)');

-- Retardataires --------------------------------------------------------------------------------
select pg_temp.as_owner();
insert into public.participants (event_id, user_id, approved) values
  ('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-000000000010', true),
  ('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-000000000011', true);
-- Hugo ne peut offrir à personne du tirage : impossible de l'insérer sans relancer.
insert into public.exclusions (event_id, giver_id, receiver_id)
select '00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-000000000011', p.user_id
from public.participants p
where p.event_id = '00000000-0000-4000-a000-0000000000e1' and p.approved and p.user_id <> '00000000-0000-4000-a000-000000000011';
create temp table v2_before as
  select giver_id, receiver_id from public.assignments where version = 2;

select pg_temp.login('00000000-0000-4000-a000-00000000000a');
select pg_temp.check(
  (select unassigned_user_ids @> array['00000000-0000-4000-a000-000000000010',
                                       '00000000-0000-4000-a000-000000000011']::uuid[]
     from public.draw_progress('00000000-0000-4000-a000-0000000000e1')),
  'draw_progress : Gaspard et Hugo listés comme non tirés');
select pg_temp.login('00000000-0000-4000-a000-00000000000b');
select pg_temp.throws($$select public.admin_add_latecomer('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-000000000010')$$,
  '42501', 'admin_add_latecomer : refusé à un non admin');
select pg_temp.login('00000000-0000-4000-a000-00000000000a');
select pg_temp.lives($$select public.admin_add_latecomer('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-000000000010')$$,
  'admin_add_latecomer : Gaspard ajouté');
select pg_temp.throws($$select public.admin_add_latecomer('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-000000000010')$$,
  '22023', 'admin_add_latecomer : refusé si déjà dans le tirage');
select pg_temp.throws($$select public.admin_add_latecomer('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-000000000011')$$,
  '22023', 'admin_add_latecomer : refusé si aucun arc ne respecte les exclusions');

select pg_temp.as_owner();
select pg_temp.check(
  (select count(*) = 5 and count(distinct giver_id) = 5 and count(distinct receiver_id) = 5
     and bool_and(public.can_give(event_id, giver_id, receiver_id))
   from public.assignments where version = 2),
  'admin_add_latecomer : 5 paires valides, chacun donne et reçoit une fois');
select pg_temp.check(
  (select count(*) from public.assignments a join pg_temp.v2_before b using (giver_id, receiver_id)
    where a.version = 2) = 3,
  'admin_add_latecomer : un seul arc du tirage modifié');
select pg_temp.login('00000000-0000-4000-a000-00000000000b');
select pg_temp.check(
  (select receiver_name = 'David' and opened_at is not null
     from public.my_assignment('00000000-0000-4000-a000-0000000000e1')),
  'admin_add_latecomer : épargne Bruno, qui a déjà ouvert son cadeau');

-- Résultats ---------------------------------------------------------------------------------
select pg_temp.as_owner();
select n, case when ok then 'ok' else 'ECHEC' end as resultat, test
from pg_temp.test_results order by n;
rollback;
