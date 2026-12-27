// Aplica as migrações em um Postgres em memória e confere as permissões.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const pasta = new URL('../supabase/migrations/', import.meta.url);
const SENHA = 'senha-de-teste';
const ANTIGO = '00000000-0000-0000-0000-0000000000aa'; // cadastrado antes da mudança de acesso
const token = {}, id = {};
let db;

// Executa um comando como a API do Supabase faria para a sessão informada.
async function como(quem, sql, params = [], papel = 'anon') {
  return db.transaction(async (tx) => {
    const cabecalhos = quem ? { 'x-mlf-sessao': token[quem] ?? quem } : {};
    await tx.query(`select set_config('request.headers', $1, true)`, [JSON.stringify(cabecalhos)]);
    await tx.exec(`set local role ${papel}`);
    return (await tx.query(sql, params)).rows;
  });
}
const dia = async (n) =>
  (await db.query(`select (public.mlf_hoje() + $1::int)::text d`, [n])).rows[0].d;
const reservar = (quem, data, n = 10) =>
  como(quem, `select public.mlf_reservar($1::date, $2::int) id`, [data, n]).then((r) => r[0].id);
const entrar = (email, senha) =>
  como(null, `select public.mlf_entrar($1, $2) r`, [email, senha]).then((r) => r[0].r);
const atualizar = (quem, alvo, status, papel, apto = '202') =>
  como(quem, `select public.mlf_atualizar_usuario($1, $2, $3, $4)`, [id[alvo], status, papel, apto]);
async function cadastrar(quem, apto) {
  token[quem] = (await como(null, `select public.mlf_cadastrar('Pessoa Teste', '82999990000', $1, 'proprietario', $2, $3) t`,
    [apto, `${quem}@teste.com`, SENHA]))[0].t;
  id[quem] = (await como(quem, 'select id from public.mlf_meu_cadastro()'))[0].id;
}

before(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  // Imitação mínima do que o Supabase já traz pronto.
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; create schema storage; create schema extensions;
    create extension pgcrypto with schema extensions;
    grant usage on schema public, auth, storage, extensions to anon, authenticated;
    create table auth.users (id uuid primary key, email text, encrypted_password text, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    create table storage.buckets (id text primary key, name text, public boolean,
      file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text);
    alter table storage.objects enable row level security;
    grant all on storage.objects to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
    insert into auth.users select '${ANTIGO}', 'Antigo@teste.com', extensions.crypt('senha-antiga', extensions.gen_salt('bf', 4)),
      '{"mlf": {"nome": "Pessoa Antiga", "telefone": "82988887777", "apartamento": "10b", "vinculo": "inquilino"}}';
    insert into auth.users values (gen_random_uuid(), 'outro@sistema.com', 'x', '{}'),
      (gen_random_uuid(), 'invalido@teste.com', 'x', '{"mlf": {"nome": "X"}}');
  `);
  for (const f of readdirSync(pasta).sort()) await db.exec(readFileSync(new URL(f, pasta), 'utf8'));

  for (const [quem, apto] of [['geral', '101'], ['admin', '102'], ['ana', '202'], ['bia', '202'], ['leo', '303']])
    await cadastrar(quem, apto);
  await db.query(`update public.mlf_usuarios set status='aprovado', papel='geral' where id=$1`, [id.geral]);
  await atualizar('geral', 'admin', 'aprovado', 'admin', '102');
  for (const quem of ['ana', 'bia']) await atualizar('admin', quem, 'aprovado', 'morador');
  await como('admin', `insert into public.mlf_documentos (tipo, titulo, data_documento, caminho)
                       values ('regimento', 'Regimento interno', '2026-01-01', 'a.pdf')`);
  await como('admin', `insert into public.mlf_cameras (nome, url) values ('Frente', 'https://exemplo/x.m3u8')`);
  await como('admin', `insert into storage.objects (bucket_id, name) values ('mlf-documentos', 'a.pdf')`);
});

test('quem não foi aprovado não vê documentos, câmera, arquivos nem agenda', async () => {
  for (const uid of ['leo', null, 'sessao-inventada'])
    for (const t of ['public.mlf_documentos', 'public.mlf_cameras', 'public.mlf_configuracoes', 'storage.objects'])
      assert.equal((await como(uid, `select * from ${t}`)).length, 0, `${uid} ${t}`);
  await assert.rejects(reservar('leo', await dia(5)), /ainda não foi aprovado/);
});

test('visitante e usuários dos outros sistemas não acessam nada', async () => {
  for (const t of ['usuarios', 'documentos', 'reservas', 'configuracoes', 'cameras']) {
    assert.equal((await como(null, `select * from public.mlf_${t}`)).length, 0);
    await assert.rejects(como(null, `select * from public.mlf_${t}`, [], 'authenticated'), /permission denied/);
  }
});

test('senhas, sessões e funções internas são inacessíveis até para o administrador geral', async () => {
  for (const t of ['credenciais', 'sessoes'])
    await assert.rejects(como('geral', `select * from public.mlf_${t}`), /permission denied/);
  await assert.rejects(como('geral', `select public.mlf_int_abrir_sessao($1)`, [id.ana]), /permission denied/);
  await assert.rejects(como('geral', `select public.mlf_int_gravar_senha($1, 'outra-senha')`, [id.ana]), /permission denied/);
});

test('cadastro antigo é aproveitado com a mesma senha; outros sistemas ficam de fora', async () => {
  const { rows } = await db.query(`select email, apartamento, status from public.mlf_usuarios where id = $1`, [ANTIGO]);
  assert.deepEqual(rows, [{ email: 'antigo@teste.com', apartamento: '10B', status: 'pendente' }]);
  assert.ok((await entrar('ANTIGO@teste.com', 'senha-antiga')).token);
  assert.match((await entrar('outro@sistema.com', 'x')).erro, /incorretos/);
  assert.equal((await db.query(`select 1 from public.mlf_usuarios where email = 'invalido@teste.com'`)).rows.length, 0);
});

test('entrada: senha certa, errada, e-mail repetido, senha curta e sair', async () => {
  assert.match((await entrar('leo@teste.com', 'errada')).erro, /incorretos/);
  token.temp = (await entrar(' LEO@teste.com ', SENHA)).token;
  assert.equal((await como('temp', 'select id from public.mlf_meu_cadastro()'))[0].id, id.leo);
  await como('temp', 'select public.mlf_sair()');
  assert.equal((await como('temp', 'select id from public.mlf_meu_cadastro()')).length, 0);
  assert.equal((await como('leo', 'select id from public.mlf_meu_cadastro()')).length, 1);
  await assert.rejects(cadastrar('leo', '1'), /já está cadastrado/);
  await assert.rejects(como(null,
    `select public.mlf_cadastrar('Novo Nome', '82999990000', '1', 'inquilino', 'n@teste.com', 'curta')`), /entre 8 e 72/);
});

test('cinco senhas erradas bloqueiam a entrada por 15 minutos', async () => {
  await cadastrar('alvo', '404');
  for (let i = 0; i < 5; i++) assert.match((await entrar('alvo@teste.com', 'errada')).erro, /incorretos/);
  assert.match((await entrar('alvo@teste.com', SENHA)).erro, /Muitas tentativas/);
  await db.query(`update public.mlf_credenciais set bloqueado_ate = now() - interval '1 second' where usuario_id = $1`, [id.alvo]);
  assert.ok((await entrar('alvo@teste.com', SENHA)).token);
});

test('sessão vencida deixa de valer', async () => {
  token.velha = (await entrar('leo@teste.com', SENHA)).token;
  await db.query(`update public.mlf_sessoes set expira_em = now() where token_hash = sha256(convert_to($1, 'UTF8'))`, [token.velha]);
  assert.equal((await como('velha', 'select id from public.mlf_meu_cadastro()')).length, 0);
});

test('senha provisória desconecta, obriga a troca e respeita a hierarquia', async () => {
  await cadastrar('eva', '505');
  await assert.rejects(como('ana', `select public.mlf_redefinir_senha($1)`, [id.eva]), /restrito/);
  await assert.rejects(como('admin', `select public.mlf_redefinir_senha($1)`, [id.geral]), /não pode ser alterado/);
  const provisoria = (await como('admin', `select public.mlf_redefinir_senha($1) s`, [id.eva]))[0].s;
  assert.equal((await como('eva', 'select id from public.mlf_meu_cadastro()')).length, 0);
  token.eva = (await entrar('eva@teste.com', provisoria)).token;
  assert.equal((await como('eva', 'select trocar_senha from public.mlf_meu_cadastro()'))[0].trocar_senha, true);
  await assert.rejects(como('eva', `select public.mlf_trocar_senha('errada', 'senha-nova-1')`), /atual está incorreta/);
  await como('eva', `select public.mlf_trocar_senha($1, 'senha-nova-1')`, [provisoria]);
  assert.equal((await como('eva', 'select trocar_senha from public.mlf_meu_cadastro()'))[0].trocar_senha, false);
  assert.ok((await entrar('eva@teste.com', 'senha-nova-1')).token);
});

test('só o administrador geral mexe em administradores', async () => {
  await assert.rejects(atualizar('admin', 'ana', 'aprovado', 'admin'), /Só o administrador geral/);
  await assert.rejects(atualizar('admin', 'geral', 'bloqueado', 'morador'), /não pode ser alterado/);
  await assert.rejects(atualizar('geral', 'ana', 'aprovado', 'geral'), /Só o administrador geral/);
  await assert.rejects(atualizar('geral', 'geral', 'bloqueado', 'morador'), /não pode ser alterado/);
  await atualizar('geral', 'ana', 'aprovado', 'admin');
  await assert.rejects(atualizar('admin', 'ana', 'bloqueado', 'morador'), /Só o administrador geral/);
  await atualizar('geral', 'ana', 'aprovado', 'morador');
  await assert.rejects(como('geral', 'select public.mlf_excluir_meu_cadastro()'), /não pode excluir/);
});

test('morador aprovado lê conteúdo, mas não altera', async () => {
  for (const t of ['public.mlf_documentos', 'public.mlf_cameras', 'storage.objects'])
    assert.equal((await como('ana', `select * from ${t}`)).length, 1);
  assert.equal((await como('ana', `select * from public.mlf_usuarios`)).length, 1);
  await assert.rejects(como('ana', `update public.mlf_usuarios set papel='admin'`), /permission denied/);
  await assert.rejects(
    atualizar('ana', 'ana', 'aprovado', 'admin'), /restrito/);
  await assert.rejects(
    como('ana', `insert into public.mlf_cameras (nome, url) values ('x1', 'https://x')`), /row-level security/);
  await assert.rejects(
    como('ana', `insert into storage.objects (bucket_id, name) values ('mlf-documentos', 'b')`), /row-level security/);
  assert.equal((await como('ana', `delete from public.mlf_documentos returning id`)).length, 0);
  assert.equal((await como('ana', `update public.mlf_configuracoes set salao_capacidade=1 returning id`)).length, 0);
});

test('cadastro aprovado não pode trocar de apartamento sozinho', async () => {
  await assert.rejects(
    como('ana', `select public.mlf_corrigir_cadastro('Ana Silva', '82999990000', '999', 'inquilino')`), /já foi analisado/);
});

test('ciclo da reserva: regras, conflito, limite, decisão e cancelamento', async () => {
  const [d1, d5, d6, d400] = await Promise.all([1, 5, 6, 400].map(dia));
  await assert.rejects(reservar('ana', d1), /antecedência/);
  await assert.rejects(reservar('ana', d400), /até 90 dias/);
  await assert.rejects(reservar('ana', d5, 51), /até 50 pessoas/);

  const reserva = await reservar('ana', d5);
  await assert.rejects(reservar('admin', d5), /já está reservada/);
  await assert.rejects(reservar('bia', d6), /limite/);
  assert.equal((await como('bia', `select * from public.mlf_reservas`)).length, 0);
  assert.deepEqual(
    await como('bia', `select data::text, status from public.mlf_datas_ocupadas($1, $2)`, [d1, d6]),
    [{ data: d5, status: 'pendente' }]);

  await assert.rejects(como('ana', `select public.mlf_decidir_reserva($1, true)`, [reserva]), /restrito/);
  await como('admin', `select public.mlf_decidir_reserva($1, true)`, [reserva]);
  await assert.rejects(como('bia', `select public.mlf_cancelar_reserva($1)`, [reserva]), /não pode ser cancelada/);
  await como('ana', `select public.mlf_cancelar_reserva($1)`, [reserva]);
  const novo = await reservar('bia', d5); // a data foi liberada
  await como('admin', `select public.mlf_decidir_reserva($1, false, 'Manutenção')`, [novo]);
  assert.equal((await como('bia', `select motivo from public.mlf_reservas`))[0].motivo, 'Manutenção');
});

test('morador bloqueado perde o acesso e não apaga o próprio registro', async () => {
  await atualizar('admin', 'bia', 'bloqueado', 'morador');
  assert.equal((await como('bia', 'select * from public.mlf_cameras')).length, 0);
  token.bia = (await entrar('bia@teste.com', SENHA)).token; // entra só para ver o aviso de bloqueio
  assert.equal((await como('bia', 'select * from public.mlf_cameras')).length, 0);
  assert.equal((await como('bia', 'select * from public.mlf_reservas')).length, 0);
  await assert.rejects(como('bia', 'select public.mlf_excluir_meu_cadastro()'), /administração/);
});

test('excluir o cadastro apaga senha, sessão e reservas', async () => {
  await como('ana', 'select public.mlf_excluir_meu_cadastro()');
  for (const [t, c] of [['usuarios', 'id'], ['credenciais', 'usuario_id'], ['sessoes', 'usuario_id'], ['reservas', 'morador_id']])
    assert.equal((await db.query(`select 1 from public.mlf_${t} where ${c} = $1`, [id.ana])).rows.length, 0, t);
});
