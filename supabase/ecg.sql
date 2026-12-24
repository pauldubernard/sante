-- =============================================================================
-- ecg.sql : les ECG ne sont jamais visibles par un ami, même si tu partages tes stats
-- -----------------------------------------------------------------------------
-- À coller UNE FOIS dans Supabase > SQL Editor > Run (on peut le relancer sans risque),
-- après partage.sql. Remplace la règle "releves_partages" par la même, sauf les ECG.
-- =============================================================================
drop policy if exists "releves_partages" on public.releves;      -- enlève l'ancienne règle
create policy "releves_partages" on public.releves for select to authenticated
  using (categorie <> 'ecg'                                       -- tout sauf les ECG
    and exists (select 1 from public.partages p                   -- et seulement si le propriétaire partage avec moi
                where p.proprietaire = releves.user_id and p.lecteur = auth.uid()));
