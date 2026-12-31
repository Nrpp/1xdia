-- Esquema de 1xdía (ya aplicado en el proyecto Supabase "1xdia").
-- Para recrearlo en otro proyecto: SQL Editor → pegar → Run.

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 30),
  created_at timestamptz not null default now()
);
create table public.challenges (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  code text not null unique,
  exercise text not null default 'pushups' check (exercise in ('pushups','squats','situps')),
  start_date date not null,
  increment int not null default 1 check (increment between 1 and 10),
  timezone text not null default 'Europe/Madrid',
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table public.members (
  challenge_id uuid not null references public.challenges(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (challenge_id, user_id)
);
create table public.submissions (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.challenges(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  day int not null check (day >= 1),
  reps_required int not null check (reps_required >= 1),
  reps_done int not null check (reps_done >= 0),
  ai_count int,
  ai_quality int check (ai_quality between 0 and 100),
  video_path text,
  late boolean not null default false,
  created_at timestamptz not null default now(),
  unique (challenge_id, user_id, day)
);
create index submissions_challenge_idx on public.submissions(challenge_id, day);
create table public.votes (
  submission_id uuid not null references public.submissions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  vote smallint not null check (vote in (-1, 1)),
  emoji text check (char_length(emoji) <= 8),
  created_at timestamptz not null default now(),
  primary key (submission_id, user_id)
);

create or replace function public.is_member(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members m where m.challenge_id = cid and m.user_id = auth.uid());
$$;
create or replace function public.challenge_day(cid uuid) returns int
language sql stable security definer set search_path = public as $$
  select ((now() at time zone c.timezone)::date - c.start_date) + 1 from public.challenges c where c.id = cid;
$$;
create or replace function public.create_challenge(p_name text, p_start date, p_exercise text default 'pushups', p_increment int default 1)
returns public.challenges language plpgsql security definer set search_path = public as $$
declare c public.challenges; v_code text; alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i int;
begin
  if auth.uid() is null then raise exception 'no autenticado'; end if;
  loop
    v_code := '';
    for i in 1..6 loop v_code := v_code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1); end loop;
    exit when not exists (select 1 from public.challenges where code = v_code);
  end loop;
  insert into public.challenges (name, code, exercise, start_date, increment, created_by)
  values (p_name, v_code, p_exercise, p_start, p_increment, auth.uid()) returning * into c;
  insert into public.members (challenge_id, user_id) values (c.id, auth.uid());
  return c;
end $$;
create or replace function public.join_challenge(p_code text) returns public.challenges
language plpgsql security definer set search_path = public as $$
declare c public.challenges;
begin
  if auth.uid() is null then raise exception 'no autenticado'; end if;
  select * into c from public.challenges where code = upper(trim(p_code));
  if not found then raise exception 'Código no válido'; end if;
  if (select count(*) from public.members where challenge_id = c.id) >= 12 then raise exception 'El reto está lleno'; end if;
  insert into public.members (challenge_id, user_id) values (c.id, auth.uid()) on conflict do nothing;
  return c;
end $$;
revoke execute on function public.is_member(uuid), public.challenge_day(uuid), public.create_challenge(text, date, text, int), public.join_challenge(text) from anon, public;
grant execute on function public.is_member(uuid), public.challenge_day(uuid), public.create_challenge(text, date, text, int), public.join_challenge(text) to authenticated;

alter table public.profiles enable row level security;
alter table public.challenges enable row level security;
alter table public.members enable row level security;
alter table public.submissions enable row level security;
alter table public.votes enable row level security;

create policy "perfiles visibles a usuarios" on public.profiles for select to authenticated using (true);
create policy "crear mi perfil" on public.profiles for insert to authenticated with check (id = (select auth.uid()));
create policy "editar mi perfil" on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy "ver mis retos" on public.challenges for select to authenticated using (public.is_member(id));
create policy "editar reto (creador)" on public.challenges for update to authenticated using (created_by = (select auth.uid())) with check (created_by = (select auth.uid()));
create policy "borrar reto (creador)" on public.challenges for delete to authenticated using (created_by = (select auth.uid()));
create policy "ver miembros" on public.members for select to authenticated using (public.is_member(challenge_id));
create policy "salir del reto" on public.members for delete to authenticated using (user_id = (select auth.uid()));
create policy "ver envíos del reto" on public.submissions for select to authenticated using (public.is_member(challenge_id));
create policy "subir mi envío" on public.submissions for insert to authenticated
  with check (user_id = (select auth.uid()) and public.is_member(challenge_id) and day <= public.challenge_day(challenge_id));
create policy "editar mi envío" on public.submissions for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and day <= public.challenge_day(challenge_id));
create policy "borrar mi envío" on public.submissions for delete to authenticated using (user_id = (select auth.uid()));
create policy "ver votos" on public.votes for select to authenticated
  using (exists (select 1 from public.submissions s where s.id = submission_id and public.is_member(s.challenge_id)));
create policy "votar" on public.votes for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.submissions s where s.id = submission_id and public.is_member(s.challenge_id) and s.user_id <> (select auth.uid())));
create policy "cambiar mi voto" on public.votes for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "quitar mi voto" on public.votes for delete to authenticated using (user_id = (select auth.uid()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('videos', 'videos', false, 52428800, array['video/webm','video/mp4','video/quicktime','video/3gpp'])
on conflict (id) do nothing;
-- Ruta de cada vídeo: <challenge_id>/<user_id>/<archivo>
create policy "ver vídeos del reto" on storage.objects for select to authenticated
  using (bucket_id = 'videos' and public.is_member(((storage.foldername(name))[1])::uuid));
create policy "subir mis vídeos" on storage.objects for insert to authenticated
  with check (bucket_id = 'videos' and (storage.foldername(name))[2] = (select auth.uid())::text and public.is_member(((storage.foldername(name))[1])::uuid));
create policy "borrar mis vídeos" on storage.objects for delete to authenticated
  using (bucket_id = 'videos' and (storage.foldername(name))[2] = (select auth.uid())::text);
