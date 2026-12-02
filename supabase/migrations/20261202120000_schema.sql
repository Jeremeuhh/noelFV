-- Socle noelFV : tables, contraintes et triggers d'inscription.
-- Le tirage est calculé dans le navigateur de l'admin (src/draw.js) puis enregistré
-- par la RPC admin_save_draw (migration rpc) : la table assignments n'est jamais
-- accessible directement aux rôles anon et authenticated.

-- Profils : une ligne par compte, créée par trigger à l'inscription.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 60),
  email text,
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  budget numeric(10, 2) check (budget >= 0),
  event_date date,
  place text,
  message text,
  status text not null default 'open' check (status in ('open', 'locked', 'drawn')),
  draw_version integer not null default 0 check (draw_version >= 0),
  -- sha256 hex du code d'invitation (voir admin_set_invite_code), jamais le code en clair.
  invite_code_hash text unique,
  -- Date d'ouverture optionnelle : avant, ni destinataire ni vidéo ne sont visibles.
  reveal_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.participants (
  event_id uuid not null references public.events (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- Foyer : deux participants du même foyer ne se tirent pas (comme dans l'appli actuelle).
  household text check (char_length(household) <= 40),
  wishes text check (char_length(wishes) <= 1000),
  approved boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);
create index participants_user_id_idx on public.participants (user_id);

-- Exclusions orientées : giver ne doit pas offrir à receiver.
create table public.exclusions (
  event_id uuid not null,
  giver_id uuid not null,
  receiver_id uuid not null,
  primary key (event_id, giver_id, receiver_id),
  foreign key (event_id, giver_id) references public.participants (event_id, user_id) on delete cascade,
  foreign key (event_id, receiver_id) references public.participants (event_id, user_id) on delete cascade,
  check (giver_id <> receiver_id)
);

-- Une version par tirage ; seule events.draw_version est la version courante.
create table public.assignments (
  event_id uuid not null references public.events (id) on delete cascade,
  version integer not null check (version > 0),
  giver_id uuid not null references public.profiles (id) on delete cascade,
  receiver_id uuid not null references public.profiles (id) on delete cascade,
  opened_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (event_id, version, giver_id),
  unique (event_id, version, receiver_id),
  check (giver_id <> receiver_id)
);

-- Une vidéo par participant et par événement, déposée par l'admin dans le bucket videos.
create table public.videos (
  event_id uuid not null references public.events (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  path text not null unique,
  size bigint check (size between 0 and 52428800),
  mime text check (mime in ('video/mp4', 'video/quicktime')),
  created_at timestamptz not null default now(),
  primary key (event_id, user_id),
  -- Même chemin que celui qu'autorise la policy Storage.
  check (path = event_id::text || '/' || user_id::text || '.mp4')
);
create index videos_user_id_idx on public.videos (user_id);

-- Empreinte d'un code d'invitation (sha256 natif, sans extension).
create function public.invite_code_digest(p_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(trim(p_code), 'UTF8')), 'hex')
$$;

-- Inscription : crée le profil depuis raw_user_meta_data.display_name et, si le lien
-- public contenait un code d'invitation valide (invite_code), inscrit le compte à
-- l'événement en attente d'approbation. Un code absent ou faux ne bloque pas l'inscription.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := left(trim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), 60);
  v_code text := new.raw_user_meta_data ->> 'invite_code';
begin
  if v_name = '' then
    v_name := left(split_part(coalesce(new.email, 'invité'), '@', 1), 60);
  end if;

  insert into public.profiles (id, display_name, email)
  values (new.id, v_name, new.email);

  if coalesce(trim(v_code), '') <> '' then
    insert into public.participants (event_id, user_id)
    select e.id, new.id
    from public.events e
    where e.invite_code_hash = public.invite_code_digest(v_code)
      and e.status = 'open'
    on conflict do nothing;
  end if;

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Garde l'email du profil aligné sur celui du compte.
create function public.handle_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row
  when (old.email is distinct from new.email)
  execute function public.handle_user_email_change();
