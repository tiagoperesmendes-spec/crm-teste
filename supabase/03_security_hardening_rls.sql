-- ==============================================================================
-- MODO PR CRM • MIGRAÇÃO DE SEGURANÇA CRÍTICA (RLS, RBAC, TRIGGERS & STORAGE)
-- Executar no Supabase SQL Editor (idempotente — seguro para re-execução)
-- ==============================================================================
-- Corrige:
--   1. Remove TODAS as políticas anónimas (anon / PUBLIC) em todas as tabelas
--   2. Bloqueia escalada de privilégios no trigger handle_new_user() (sempre 'viewer')
--   3. Bloqueia auto-promoção de role na tabela public.profiles (WITH CHECK)
--   4. Fixa SET search_path = '' em todas as funções SECURITY DEFINER
--   5. Aplica políticas RLS explícitas por operação (SELECT/INSERT/UPDATE/DELETE)
--      com (select auth.uid()) e (select private.current_user_role()) otimizados
--   6. Cria bucket privado 'project-documents' com limites MIME/tamanho e RLS
-- ==============================================================================

BEGIN;

-- 1. ESQUEMA PRIVADO PARA FUNÇÕES INTERNAS DE SEGURANÇA (NÃO EXPOSTO À API)
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

-- Garantir colunas necessárias e índices para políticas RLS
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS links_documents JSONB DEFAULT '[]'::JSONB;
CREATE INDEX IF NOT EXISTS idx_daily_contacts_user_id ON public.daily_contacts(user_id);
CREATE INDEX IF NOT EXISTS idx_projects_manager_id ON public.projects(manager_id);
CREATE INDEX IF NOT EXISTS idx_tasks_assignee_id ON public.tasks(assignee_id);

-- 2. ATIVAR RLS EM TODAS AS TABELAS PÚBLICAS
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_outlets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journalists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clippings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pr_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.press_releases ENABLE ROW LEVEL SECURITY;

-- Revogar privilégios da role anónima nas tabelas de negócio
REVOKE ALL ON TABLE
  public.profiles,
  public.media_outlets,
  public.journalists,
  public.projects,
  public.tasks,
  public.daily_contacts,
  public.clippings,
  public.pr_requests,
  public.press_releases
FROM anon;

-- 3. FUNÇÃO PRIVADA DE ROLE (OTIMIZADA E SEGURA CONTRA SEARCH_PATH HIJACKING)
CREATE OR REPLACE FUNCTION private.current_user_role()
RETURNS public.user_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p.role
  FROM public.profiles p
  WHERE p.id = (SELECT auth.uid());
$$;

REVOKE ALL ON FUNCTION private.current_user_role() FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_user_role() TO authenticated;

-- Endurecer também public.current_user_role() caso exista de migrações anteriores
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS public.user_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p.role
  FROM public.profiles p
  WHERE p.id = (SELECT auth.uid());
$$;

REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;

-- 4. ENDURECER TRIGGERS SECURITY DEFINER (NUNCA CONFIAR EM raw_user_meta_data->>'role')
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, role)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''), split_part(NEW.email, '@', 1)),
    'viewer'::public.user_role
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

CREATE OR REPLACE FUNCTION public.update_journalist_last_contact()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.journalist_id IS NOT NULL THEN
    UPDATE public.journalists
    SET last_contact_date = NEW.contact_date,
        updated_at = timezone('utc'::text, now())
    WHERE id = NEW.journalist_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_daily_contact_logged ON public.daily_contacts;
CREATE TRIGGER on_daily_contact_logged
  AFTER INSERT OR UPDATE ON public.daily_contacts
  FOR EACH ROW EXECUTE FUNCTION public.update_journalist_last_contact();

-- 5. REMOVER TODAS AS POLÍTICAS ANTIGAS / PERMISSIVAS / ANÓNIMAS
DO $$
DECLARE
  pol RECORD;
  target_tables text[] := ARRAY[
    'profiles', 'media_outlets', 'journalists', 'projects',
    'tasks', 'daily_contacts', 'clippings', 'pr_requests', 'press_releases'
  ];
BEGIN
  FOR pol IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = ANY(target_tables)
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I;', pol.policyname, pol.schemaname, pol.tablename);
  END LOOP;
END $$;

-- 6. POLÍTICAS RLS ESTRITAS PARA PROFILES (SEM AUTO-PROMOÇÃO DE ROLE)
CREATE POLICY "profiles_select_authenticated"
  ON public.profiles FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "profiles_insert_self_viewer"
  ON public.profiles FOR INSERT TO authenticated
  WITH CHECK (
    id = (SELECT auth.uid())
    AND role = 'viewer'::public.user_role
  );

CREATE POLICY "profiles_update_self_keep_role"
  ON public.profiles FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()))
  WITH CHECK (
    id = (SELECT auth.uid())
    AND role = (SELECT private.current_user_role())
  );

CREATE POLICY "profiles_update_director"
  ON public.profiles FOR UPDATE TO authenticated
  USING ((SELECT private.current_user_role()) = 'director'::public.user_role)
  WITH CHECK ((SELECT private.current_user_role()) = 'director'::public.user_role);

CREATE POLICY "profiles_delete_director"
  ON public.profiles FOR DELETE TO authenticated
  USING ((SELECT private.current_user_role()) = 'director'::public.user_role);

-- 7. POLÍTICAS RLS EXPLÍCITAS (SELECT / INSERT / UPDATE / DELETE) POR TABELA
-- Regras RBAC MODO:
--   • director: leitura, criação, edição e eliminação total
--   • press_officer / junior (Técnico): leitura, criação e edição (sem eliminação)
--   • viewer (Convidado): apenas leitura (SELECT)
--   • anon: bloqueado totalmente

-- A. TASKS
CREATE POLICY "tasks_select_auth" ON public.tasks
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "tasks_insert_staff" ON public.tasks
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.current_user_role()) IN ('director'::public.user_role, 'press_officer'::public.user_role, 'junior'::public.user_role));
CREATE POLICY "tasks_update_staff" ON public.tasks
  FOR UPDATE TO authenticated
  USING ((SELECT private.current_user_role()) IN ('director'::public.user_role, 'press_officer'::public.user_role, 'junior'::public.user_role))
  WITH CHECK ((SELECT private.current_user_role()) IN ('director'::public.user_role, 'press_officer'::public.user_role, 'junior'::public.user_role));
CREATE POLICY "tasks_delete_director" ON public.tasks
  FOR DELETE TO authenticated
  USING ((SELECT private.current_user_role()) = 'director'::public.user_role);

-- B. PROJECTS
CREATE POLICY "projects_select_auth" ON public.projects
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "projects_insert_staff" ON public.projects
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.current_user_role()) IN ('director'::public.user_role, 'press_officer'::public.user_role, 'junior'::public.user_role));
CREATE POLICY "projects_update_staff" ON public.projects
  FOR UPDATE TO authenticated
  USING ((SELECT private.current_user_role()) IN ('director'::public.user_role, 'press_officer'::public.user_role, 'junior'::public.user_role))
  WITH CHECK ((SELECT private.current_user_role()) IN ('director'::public.user_role, 'press_officer'::public.user_role, 'junior'::public.user_role));
CREATE POLICY "projects_delete_director" ON public.projects
  FOR DELETE TO authenticated
  USING ((SELECT private.current_user_role()) = 'director'::public.user_role);

-- C. JOURNALISTS (Diretor e Técnico podem editar ficha; só Diretor elimina)
CREATE POLICY "journalists_select_auth" ON public.journalists
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "journalists_insert_staff" ON public.journalists
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.current_user_role()) IN ('director'::public.user_role, 'press_officer'::public.user_role, 'junior'::public.user_role));
CREATE POLICY "journalists_update_staff" ON public.journalists
  FOR UPDATE TO authenticated
  USING ((SELECT private.current_user_role()) IN ('director'::public.user_role, 'press_officer'::public.user_role, 'junior'::public.user_role))
  WITH CHECK ((SELECT private.current_user_role()) IN ('director'::public.user_role, 'press_officer'::public.user_role, 'junior'::public.user_role));
CREATE POLICY "journalists_delete_director" ON public.journalists
  FOR DELETE TO authenticated
  USING ((SELECT private.current_user_role()) = 'director'::public.user_role);

-- D. MEDIA OUTLETS
CREATE POLICY "media_outlets_select_auth" ON public.media_outlets
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "media_outlets_insert_staff" ON public.media_outlets
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.current_user_role()) IN ('director'::public.user_role, 'press_officer'::public.user_role, 'junior'::public.user_role));
CREATE POLICY "media_outlets_update_staff" ON public.media_outlets
  FOR UPDATE TO authenticated
  USING ((SELECT private.current_user_role()) IN ('director'::public.user_role, 'press_officer'::public.user_role, 'junior'::public.user_role))
  WITH CHECK ((SELECT private.current_user_role()) IN ('director'::public.user_role, 'press_officer'::public.user_role, 'junior'::public.user_role));
CREATE POLICY "media_outlets_delete_director" ON public.media_outlets
  FOR DELETE TO authenticated
  USING ((SELECT private.current_user_role()) = 'director'::public.user_role);

-- E. DAILY CONTACTS (vincula user_id ao utilizador autenticado em INSERT)
CREATE POLICY "daily_contacts_select_auth" ON public.daily_contacts
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "daily_contacts_insert_staff" ON public.daily_contacts
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT private.current_user_role()) IN ('director'::public.user_role, 'press_officer'::public.user_role, 'junior'::public.user_role)
    AND (user_id IS NULL OR user_id = (SELECT auth.uid()))
  );
CREATE POLICY "daily_contacts_update_staff" ON public.daily_contacts
  FOR UPDATE TO authenticated
  USING ((SELECT private.current_user_role()) IN ('director'::public.user_role, 'press_officer'::public.user_role, 'junior'::public.user_role))
  WITH CHECK (
    (SELECT private.current_user_role()) IN ('director'::public.user_role, 'press_officer'::public.user_role, 'junior'::public.user_role)
    AND (user_id IS NULL OR user_id = (SELECT auth.uid()) OR (SELECT private.current_user_role()) = 'director'::public.user_role)
  );
CREATE POLICY "daily_contacts_delete_director" ON public.daily_contacts
  FOR DELETE TO authenticated
  USING ((SELECT private.current_user_role()) = 'director'::public.user_role);

-- F. CLIPPINGS
CREATE POLICY "clippings_select_auth" ON public.clippings
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "clippings_insert_staff" ON public.clippings
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.current_user_role()) IN ('director'::public.user_role, 'press_officer'::public.user_role, 'junior'::public.user_role));
CREATE POLICY "clippings_update_staff" ON public.clippings
  FOR UPDATE TO authenticated
  USING ((SELECT private.current_user_role()) IN ('director'::public.user_role, 'press_officer'::public.user_role, 'junior'::public.user_role))
  WITH CHECK ((SELECT private.current_user_role()) IN ('director'::public.user_role, 'press_officer'::public.user_role, 'junior'::public.user_role));
CREATE POLICY "clippings_delete_director" ON public.clippings
  FOR DELETE TO authenticated
  USING ((SELECT private.current_user_role()) = 'director'::public.user_role);

-- G. PR REQUESTS
CREATE POLICY "pr_requests_select_auth" ON public.pr_requests
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "pr_requests_insert_staff" ON public.pr_requests
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.current_user_role()) IN ('director'::public.user_role, 'press_officer'::public.user_role, 'junior'::public.user_role));
CREATE POLICY "pr_requests_update_staff" ON public.pr_requests
  FOR UPDATE TO authenticated
  USING ((SELECT private.current_user_role()) IN ('director'::public.user_role, 'press_officer'::public.user_role, 'junior'::public.user_role))
  WITH CHECK ((SELECT private.current_user_role()) IN ('director'::public.user_role, 'press_officer'::public.user_role, 'junior'::public.user_role));
CREATE POLICY "pr_requests_delete_director" ON public.pr_requests
  FOR DELETE TO authenticated
  USING ((SELECT private.current_user_role()) = 'director'::public.user_role);

-- H. PRESS RELEASES
CREATE POLICY "press_releases_select_auth" ON public.press_releases
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "press_releases_insert_staff" ON public.press_releases
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.current_user_role()) IN ('director'::public.user_role, 'press_officer'::public.user_role, 'junior'::public.user_role));
CREATE POLICY "press_releases_update_staff" ON public.press_releases
  FOR UPDATE TO authenticated
  USING ((SELECT private.current_user_role()) IN ('director'::public.user_role, 'press_officer'::public.user_role, 'junior'::public.user_role))
  WITH CHECK ((SELECT private.current_user_role()) IN ('director'::public.user_role, 'press_officer'::public.user_role, 'junior'::public.user_role));
CREATE POLICY "press_releases_delete_director" ON public.press_releases
  FOR DELETE TO authenticated
  USING ((SELECT private.current_user_role()) = 'director'::public.user_role);

-- 8. BUCKET PRIVADO DE DOCUMENTOS DE PROJETO (SEM SVG/HTML, LIMITE 5 MB)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'project-documents',
  'project-documents',
  false,
  5242880,
  ARRAY[
    'application/pdf',
    'image/png',
    'image/jpeg',
    'image/webp',
    'text/plain',
    'text/csv',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ]
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 5242880,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "project_docs_select_auth" ON storage.objects;
CREATE POLICY "project_docs_select_auth" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'project-documents');

DROP POLICY IF EXISTS "project_docs_insert_staff" ON storage.objects;
CREATE POLICY "project_docs_insert_staff" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'project-documents'
    AND (SELECT private.current_user_role()) IN ('director'::public.user_role, 'press_officer'::public.user_role, 'junior'::public.user_role)
  );

DROP POLICY IF EXISTS "project_docs_delete_director" ON storage.objects;
CREATE POLICY "project_docs_delete_director" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'project-documents'
    AND (SELECT private.current_user_role()) = 'director'::public.user_role
  );

-- 9. SINCRONIZAR UTILIZADORES DE auth.users E ATRIBUIR ROLES OFICIAIS DA EQUIPA
-- Remove eventuais perfis órfãos (de contas eliminadas) para evitar conflito de email único
DELETE FROM public.profiles
WHERE id NOT IN (SELECT id FROM auth.users);

-- Cria ou atualiza todos os perfis existentes em auth.users com o nome e role corretos
INSERT INTO public.profiles (id, email, full_name, role)
SELECT
  u.id,
  u.email,
  CASE
    WHEN lower(u.email) = 'tiagoperesmendes@gmail.com' THEN 'Tiago Mendes'
    WHEN lower(u.email) = 'leonor.rp.faculdade@gmail.com' THEN 'Leonor Rodrigues'
    WHEN lower(u.email) = 'tiagoperesmendesps4@gmail.com' THEN 'Tiago Mendes (Convidado)'
    ELSE COALESCE(NULLIF(trim(u.raw_user_meta_data->>'full_name'), ''), split_part(u.email, '@', 1))
  END,
  CASE
    WHEN lower(u.email) = 'tiagoperesmendes@gmail.com' THEN 'director'::public.user_role
    WHEN lower(u.email) = 'leonor.rp.faculdade@gmail.com' THEN 'press_officer'::public.user_role
    WHEN lower(u.email) = 'tiagoperesmendesps4@gmail.com' THEN 'viewer'::public.user_role
    ELSE COALESCE((SELECT p.role FROM public.profiles p WHERE p.id = u.id), 'viewer'::public.user_role)
  END
FROM auth.users u
ON CONFLICT (id) DO UPDATE
SET
  email = EXCLUDED.email,
  full_name = EXCLUDED.full_name,
  role = EXCLUDED.role,
  updated_at = timezone('utc'::text, now());

COMMIT;
