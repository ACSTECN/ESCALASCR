// Edge Function: reset-password-public
// Reset de senha SEM login (tela de "Esqueceu senha").
// Fluxo em duas etapas:
//   1) { email, codigo }            -> apenas valida o codigo de acesso e o e-mail.
//   2) { email, codigo, novaSenha } -> redefine a senha de fato.
// O codigo de acesso e validado aqui no servidor (nunca no cliente).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// Codigo de acesso compartilhado para liberar o reset.
const CODIGO_ACESSO = 'mudar@123';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    const { email, codigo, novaSenha } = await req.json();

    if (!email || !codigo) {
      return json({ error: 'Informe o e-mail e a senha de acesso' }, 400);
    }

    if (String(codigo) !== CODIGO_ACESSO) {
      return json({ error: 'Senha de acesso incorreta' }, 401);
    }

    const emailNormalizado = String(email).trim().toLowerCase();

    // Localiza o usuário pelo e-mail na tabela de perfis.
    let userId: string | null = null;
    let nome: string | null = null;

    const { data: perfil } = await supabase
      .from('usuarios')
      .select('id, nome')
      .eq('email', emailNormalizado)
      .maybeSingle();

    if (perfil?.id) {
      userId = perfil.id;
      nome = perfil.nome ?? null;
    } else {
      // Fallback: procura no auth.users (caso o perfil ainda não exista).
      const { data: lista } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
      const achado = lista?.users?.find(
        (u) => (u.email ?? '').toLowerCase() === emailNormalizado
      );
      if (achado) userId = achado.id;
    }

    if (!userId) {
      return json({ error: 'E-mail não encontrado' }, 404);
    }

    // Etapa 1: sem nova senha -> apenas confirma que pode redefinir.
    if (!novaSenha) {
      return json({ success: true, verificado: true, nome });
    }

    // Etapa 2: redefine a senha.
    if (String(novaSenha).length < 6) {
      return json({ error: 'A senha deve ter ao menos 6 caracteres' }, 400);
    }

    const { error } = await supabase.auth.admin.updateUserById(userId, {
      password: String(novaSenha),
    });

    if (error) {
      return json({ error: error.message }, 400);
    }

    return json({ success: true, redefinido: true });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Erro interno' }, 500);
  }
});
