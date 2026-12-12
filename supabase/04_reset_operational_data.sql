-- =============================================================================
-- MODO CRM — LIMPEZA DE DADOS OPERACIONAIS (MANTER JORNALISTAS, MEIOS E ACESSOS)
-- =============================================================================
-- O que este script ELIMINA:
--   - Projetos (public.projects)
--   - Tarefas (public.tasks)
--   - Contactos diários (public.daily_contacts)
--   - Clippings (public.clippings)
--   - Pedidos de imprensa (public.pr_requests)
--   - Comunicados / Press releases (public.press_releases)
--   - Datas antigas de último contacto de teste nos jornalistas (last_contact_date = NULL)
--
-- O que este script PRESERVA INTACTO:
--   - Acessos e contas de utilizadores (auth.users e public.profiles)
--   - Base de dados de Jornalistas (public.journalists)
--   - Base de dados de Meios de Comunicação (public.media_outlets)
-- =============================================================================

BEGIN;

-- 1. Eliminar dados operacionais respeitando dependências de chaves estrangeiras
DELETE FROM public.tasks;
DELETE FROM public.daily_contacts;
DELETE FROM public.clippings;
DELETE FROM public.pr_requests;
DELETE FROM public.press_releases;
DELETE FROM public.projects;

-- 2. Limpar apenas o registo antigo de último contacto de teste nos jornalistas
--    (mantém 100% dos jornalistas, meios, emails, telefones, RGPD e notas)
UPDATE public.journalists
SET last_contact_date = NULL;

COMMIT;

-- 3. Verificação final das contagens
SELECT 'profiles (acessos)' AS tabela, COUNT(*) AS registos FROM public.profiles
UNION ALL
SELECT 'media_outlets (meios)', COUNT(*) FROM public.media_outlets
UNION ALL
SELECT 'journalists (jornalistas)', COUNT(*) FROM public.journalists
UNION ALL
SELECT 'projects (projetos)', COUNT(*) FROM public.projects
UNION ALL
SELECT 'tasks (tarefas)', COUNT(*) FROM public.tasks
UNION ALL
SELECT 'daily_contacts (contactos)', COUNT(*) FROM public.daily_contacts
UNION ALL
SELECT 'clippings', COUNT(*) FROM public.clippings
UNION ALL
SELECT 'pr_requests', COUNT(*) FROM public.pr_requests
UNION ALL
SELECT 'press_releases', COUNT(*) FROM public.press_releases;
