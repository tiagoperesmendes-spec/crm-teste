import { createClient } from '@/lib/supabase/server';
import type { UserRole } from '@/lib/supabase/roles';

export async function requireRole(allowedRoles: UserRole[]) {
  const supabase = createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new Error('UNAUTHORIZED');
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single();

  const role = (profile?.role as UserRole | undefined) ?? 'viewer';
  if (profileError || !allowedRoles.includes(role)) {
    throw new Error('FORBIDDEN');
  }

  return { supabase, user, role };
}
