import { createClient } from 'npm:@supabase/supabase-js@2.57.4';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey',
};

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization') ?? '';
    const token = authHeader.replace('Bearer ', '');

    // client bound to the caller's JWT: used to verify who is calling
    const callerClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } }
    );
    const { data: userData, error: userErr } = await callerClient.auth.getUser(token);
    if (userErr || !userData.user) {
      return new Response(JSON.stringify({ error: 'Non authentifié' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const callerId = userData.user.id;

    // service client bypasses RLS for privileged operations
    const admin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );

    const body = await req.json();
    const action: string = body.action ?? 'add';

    // Determine platform-admin authority before requiring a tenant. Password resets
    // are a platform-level action and do not belong to any one workspace.
    const { data: profile } = await admin
      .from('profiles')
      .select('is_super_admin')
      .eq('id', callerId)
      .maybeSingle();
    const isSuperAdmin = profile?.is_super_admin === true;

    if (action === 'reset_password') {
      if (!isSuperAdmin) {
        return new Response(JSON.stringify({ error: 'Réservé au Super Admin' }), {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const targetUserId: string | undefined = body.user_id;
      const newPassword: string | undefined = body.password ? String(body.password) : undefined;
      if (!targetUserId || !newPassword || newPassword.length < 6) {
        return new Response(JSON.stringify({ error: 'user_id et mot de passe (6 caractères min.) requis' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const { error: updErr } = await admin.auth.admin.updateUserById(targetUserId, { password: newPassword });
      if (updErr) {
        return new Response(JSON.stringify({ error: updErr.message }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const tenantId: string | undefined = body.tenant_id;
    if (!tenantId) {
      return new Response(JSON.stringify({ error: 'tenant_id requis' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Member management is restricted to the owner or platform admin.
    const { data: tenant } = await admin
      .from('tenants')
      .select('owner_id')
      .eq('id', tenantId)
      .maybeSingle();
    if (!tenant) {
      return new Response(JSON.stringify({ error: 'Espace introuvable' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const isOwner = tenant.owner_id === callerId;
    if (!isSuperAdmin && !isOwner) {
      return new Response(JSON.stringify({ error: 'Seul le propriétaire peut gérer les membres' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // ---------------------------------------------------------------- remove
    if (action === 'remove') {
      const targetUserId: string | undefined = body.user_id;
      if (!targetUserId) {
        return new Response(JSON.stringify({ error: 'user_id requis' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      if (targetUserId === tenant.owner_id) {
        return new Response(JSON.stringify({ error: 'Impossible de retirer le propriétaire' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      await admin.from('tenant_users').delete().eq('tenant_id', tenantId).eq('user_id', targetUserId);
      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // ---------------------------------------------------------------- add
    const email = String(body.email ?? '').trim().toLowerCase();
    const password: string | undefined = body.password ? String(body.password) : undefined;
    const fullName = String(body.full_name ?? '').trim();
    const roleKey = String(body.role ?? 'employee');
    const tenantRoles = new Set(['owner', 'manager', 'accountant', 'sales', 'employee', 'teacher', 'student', 'customer']);
    if (!tenantRoles.has(roleKey) || (roleKey === 'owner' && !isSuperAdmin)) {
      return new Response(JSON.stringify({ error: 'Rôle non autorisé pour cette opération' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (!email) {
      return new Response(JSON.stringify({ error: 'E-mail requis' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // find existing profile by email
    const { data: existing } = await admin
      .from('profiles')
      .select('id')
      .eq('email', email)
      .maybeSingle();

    let userId = existing?.id as string | undefined;

    if (!userId) {
      if (!password || password.length < 6) {
        return new Response(
          JSON.stringify({ error: 'Compte inexistant : un mot de passe (6 caractères min.) est requis pour le créer' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      const { data: created, error: createErr } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
      });
      if (createErr || !created.user) {
        return new Response(
          JSON.stringify({ error: createErr?.message ?? 'Création du compte impossible' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      userId = created.user.id;
      await admin.from('profiles').upsert({
        id: userId,
        email,
        full_name: fullName,
        locale: 'fr',
        is_super_admin: false,
      });
    }

    // resolve system role
    const { data: role } = await admin
      .from('roles')
      .select('id')
      .eq('key', roleKey)
      .is('tenant_id', null)
      .maybeSingle();

    const { error: memberErr } = await admin.from('tenant_users').upsert(
      { tenant_id: tenantId, user_id: userId, role_id: role?.id ?? null, status: 'active' },
      { onConflict: 'tenant_id,user_id' }
    );
    if (memberErr) {
      return new Response(JSON.stringify({ error: memberErr.message }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // when adding an owner, set the tenant owner_id
    if (roleKey === 'owner') {
      await admin.from('tenants').update({ owner_id: userId }).eq('id', tenantId);
    }

    return new Response(JSON.stringify({ ok: true, user_id: userId }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Erreur inconnue' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
