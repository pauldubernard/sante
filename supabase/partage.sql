-- =============================================================================
-- partage.sql : plusieurs comptes (amis invités) + « coach d'équipe »
-- -----------------------------------------------------------------------------
-- À coller UNE FOIS dans Supabase > SQL Editor > Run (on peut le relancer sans risque).
--
-- 1) Table "partages" : une ligne = « le propriétaire montre ses statistiques au lecteur ».
--    C'est TOUJOURS le propriétaire qui décide (il ajoute ou retire le lecteur).
-- 2) Règles de lecture en plus sur "releves" et "archive" : un lecteur peut LIRE
--    (jamais modifier) les lignes de quelqu'un qui les partage avec lui.
-- 3) Petites fonctions appelées par la page :
--    partager_avec(email), partages_recus(), est_principal(), supprimer_mon_compte()
-- =============================================================================

create table if not exists public.partages (
  proprietaire  uuid not null default auth.uid()            -- celui qui partage ses stats
                references auth.users (id) on delete cascade,
  lecteur       uuid not null                               -- celui qui peut les voir
                references auth.users (id) on delete cascade,
  lecteur_email text not null,                              -- pour l'afficher dans la page du propriétaire
  cree          timestamptz not null default now(),
  primary key (proprietaire, lecteur)                       -- pas de doublon
);
alter table public.partages enable row level security;

-- Le propriétaire et le lecteur voient la ligne ; seul le propriétaire peut la supprimer
drop policy if exists "partages_voir" on public.partages;
create policy "partages_voir" on public.partages for select to authenticated
  using (proprietaire = auth.uid() or lecteur = auth.uid());
drop policy if exists "partages_retirer" on public.partages;
create policy "partages_retirer" on public.partages for delete to authenticated
  using (proprietaire = auth.uid());
grant select, delete on public.partages to authenticated;   -- l'ajout passe par la fonction partager_avec()

-- Lecture des relevés et de l'historique d'un ami qui partage avec moi (lecture SEULE)
drop policy if exists "releves_partages" on public.releves;
create policy "releves_partages" on public.releves for select to authenticated
  using (exists (select 1 from public.partages p where p.proprietaire = releves.user_id and p.lecteur = auth.uid()));
drop policy if exists "archive_partagee" on public.archive;
create policy "archive_partagee" on public.archive for select to authenticated
  using (exists (select 1 from public.partages p where p.proprietaire = archive.user_id and p.lecteur = auth.uid()));

-- partager_avec('ami@exemple.fr') : retrouve le compte par son e-mail et ajoute le partage.
-- "security definer" = la fonction a le droit de lire la liste des comptes (la page, elle, ne l'a pas).
create or replace function public.partager_avec(email_ami text) returns void
language plpgsql security definer set search_path = public as $$
declare ami uuid;
begin
  select id into ami from auth.users where lower(email) = lower(trim(email_ami));
  if ami is null then raise exception 'Aucun compte avec cette adresse e-mail'; end if;
  if ami = auth.uid() then raise exception 'C''est ta propre adresse'; end if;
  insert into public.partages (proprietaire, lecteur, lecteur_email)
    values (auth.uid(), ami, lower(trim(email_ami))) on conflict do nothing;
end $$;

-- partages_recus() : les personnes qui me montrent leurs stats (identifiant, e-mail, prénom noté dans leur profil)
create or replace function public.partages_recus()
returns table (proprietaire uuid, email text, prenom text)
language sql security definer set search_path = public as $$
  select p.proprietaire, u.email::text,
         (select r.donnees->>'prenom' from public.releves r
           where r.user_id = p.proprietaire and r.categorie = 'fiche' and r.cle = 'moi')
  from public.partages p join auth.users u on u.id = p.proprietaire
  where p.lecteur = auth.uid();
$$;

-- est_principal() : vrai pour le PREMIER compte créé (Paul), le seul qui reçoit les e-mails (offre gratuite)
create or replace function public.est_principal() returns boolean
language sql security definer set search_path = public as $$
  select auth.uid() = (select id from auth.users order by created_at limit 1);
$$;

-- supprimer_mon_compte() : efface le compte de la personne connectée ;
-- "on delete cascade" efface aussi tous ses relevés, son historique, ses partages et ses messages.
create or replace function public.supprimer_mon_compte() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  delete from public.coach_messages  where user_id = auth.uid();   -- au cas où ces tables n'auraient pas de cascade
  delete from public.coach_documents where user_id = auth.uid();
  delete from auth.users where id = auth.uid();
end $$;

-- Seules les personnes connectées peuvent appeler ces fonctions
revoke execute on function public.partager_avec(text), public.partages_recus(), public.est_principal(), public.supprimer_mon_compte() from public, anon;
grant execute on function public.partager_avec(text), public.partages_recus(), public.est_principal(), public.supprimer_mon_compte() to authenticated;
