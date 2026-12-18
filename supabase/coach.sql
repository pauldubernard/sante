-- =============================================================================
-- coach.sql : tables du coach santé virtuel (à exécuter une fois dans le
-- SQL Editor de Supabase, après schema.sql).
-- Deux tables :
--   coach_messages  : l'historique de la discussion (tes questions + réponses)
--   coach_documents : le texte extrait des documents que tu envoies au coach
-- Comme pour les relevés, chaque ligne appartient à un utilisateur et la
-- sécurité "RLS" empêche quiconque d'autre de la lire.
-- =============================================================================

-- ---------- 1) Historique de la discussion ----------
create table if not exists public.coach_messages (
  id        bigint generated always as identity primary key,           -- numéro automatique (ordre d'arrivée)
  user_id   uuid not null default auth.uid()                           -- propriétaire = utilisateur connecté
            references auth.users on delete cascade,                   -- supprimé si l'utilisateur est supprimé
  role      text not null check (role in ('user', 'model')),           -- 'user' = toi, 'model' = le coach
  texte     text not null,                                             -- contenu du message
  sources   jsonb,                                                     -- liens internet utilisés par le coach
  document  text,                                                      -- nom du document joint (s'il y en a un)
  cree      timestamptz not null default now()                         -- date et heure du message
);

-- ---------- 2) Documents envoyés au coach ----------
create table if not exists public.coach_documents (
  id        bigint generated always as identity primary key,           -- numéro automatique
  user_id   uuid not null default auth.uid()                           -- propriétaire
            references auth.users on delete cascade,
  nom       text not null,                                             -- nom du fichier (ex. prise-de-sang.pdf)
  texte     text not null,                                             -- contenu extrait par l'IA (texte lisible)
  cree      timestamptz not null default now()                         -- date d'envoi
);

-- ---------- 3) Sécurité : chacun ne voit que ses propres lignes ----------
alter table public.coach_messages  enable row level security;         -- active le filtrage par ligne
alter table public.coach_documents enable row level security;

drop policy if exists "mes messages" on public.coach_messages;         -- permet de relancer le script sans erreur
create policy "mes messages" on public.coach_messages
  for all to authenticated                                             -- lecture, ajout, suppression
  using (user_id = auth.uid()) with check (user_id = auth.uid());     -- uniquement ses propres lignes

drop policy if exists "mes documents" on public.coach_documents;
create policy "mes documents" on public.coach_documents
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------- 4) Droits d'accès à travers l'API REST ----------
grant select, insert, delete on public.coach_messages  to authenticated;   -- pas de modification : un message ne change plus
grant select, insert, delete on public.coach_documents to authenticated;
