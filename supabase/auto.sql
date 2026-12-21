-- =============================================================================
-- auto.sql : tâches automatiques (à exécuter une fois dans le SQL Editor de
-- Supabase, après schema.sql et coach.sql).
-- Ce script prépare :
--   1) une colonne "genre" dans l'historique du coach, pour reconnaître les
--      messages automatiques du matin ('matin') des messages normaux (vide)
--   2) une table "auto_envois" qui note chaque envoi déjà fait (anti-doublon)
--   3) une "horloge" (pg_cron) qui appelle la fonction "auto" toutes les heures
-- =============================================================================

-- ---------- 1) Genre des messages du coach ----------
alter table public.coach_messages add column if not exists genre text;   -- null = discussion normale, 'matin' = message automatique

-- ---------- 2) Journal des envois automatiques ----------
-- Une ligne par envoi : (genre, période). La clé primaire empêche d'envoyer
-- deux fois le même bilan, même si l'horloge appelle la fonction plusieurs fois.
create table if not exists public.auto_envois (
  genre    text not null,                     -- 'matin', 'semaine', 'mois' ou 'synchro'
  periode  text not null,                     -- ex. '2026-12-21' (jour), '2026-12' (mois)
  cree     timestamptz not null default now(),-- date et heure de l'envoi
  primary key (genre, periode)                -- un seul envoi par genre et par période
);
alter table public.auto_envois enable row level security;   -- aucune règle = personne ne peut la lire depuis la page
                                                             -- (seule la fonction "auto", avec la clé secrète, y a accès)

-- ---------- 2 bis) Droits de la fonction "auto" ----------
-- Elle utilise le rôle "service_role" (clé secrète, jamais dans la page) :
-- il faut lui donner explicitement le droit de lire et d'écrire ces tables.
grant select on public.releves to service_role;                              -- lire tes relevés
grant select, insert on public.coach_messages to service_role;               -- écrire le message du matin
grant select, insert, delete on public.auto_envois to service_role;          -- journal anti-doublon

-- ---------- 3) Horloge : appel de la fonction toutes les heures ----------
create extension if not exists pg_cron;      -- planificateur de tâches (comme un "cron" Linux)
create extension if not exists pg_net;       -- permet à la base d'appeler une adresse web

-- Supprime l'ancienne tâche si le script est relancé (sinon erreur "existe déjà")
select cron.unschedule('sante-auto') where exists (select 1 from cron.job where jobname = 'sante-auto');

-- Toutes les heures, à la minute 5 ('5 * * * *'), la base appelle la fonction "auto".
-- C'est la fonction qui regarde l'heure de Paris et décide quoi faire
-- (message du matin à 8 h, bilan le dimanche à 20 h, bilan du mois le 1er à 8 h).
select cron.schedule('sante-auto', '5 * * * *', $$
  select net.http_post(
    url     := 'https://hqirskicenvtuvvxqpzb.supabase.co/functions/v1/auto',              -- adresse de la fonction
    headers := '{"Content-Type": "application/json", "apikey": "sb_publishable_GrsQkNMu659yOjKtEWw1Rg_UPhzGlIp"}'::jsonb, -- clé PUBLIQUE (sans danger)
    body    := '{}'::jsonb,                                                                -- rien à envoyer
    timeout_milliseconds := 60000                                                          -- 1 min max (Gemini peut être lent)
  );
$$);
