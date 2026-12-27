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

// Banco com as migrações até a informada (ou todas).
async function criarBanco(ate = '~') {
  const db = new PGlite({ extensions: { pgcrypto } });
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
  for (const f of readdirSync(pasta).sort().filter((n) => n <= ate)) await db.exec(readFileSync(new URL(f, pasta), 'utf8'));
  return db;
}

before(async () => {
  db = await criarBanco();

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
  await assert.rejects(como('ana', `select public.mlf_redefinir_senha($1)`, [id.eva]), /restrito|não permite/);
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
    atualizar('ana', 'ana', 'aprovado', 'admin'), /restrito|não permite/);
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

  await assert.rejects(como('ana', `select public.mlf_decidir_reserva($1, true)`, [reserva]), /restrito|não permite/);
  await como('admin', `select public.mlf_decidir_reserva($1, true)`, [reserva]);
  await assert.rejects(como('bia', `select public.mlf_cancelar_reserva($1)`, [reserva]), /não pode ser cancelada/);
  await como('ana', `select public.mlf_cancelar_reserva($1)`, [reserva]);
  const novo = await reservar('bia', d5); // a data foi liberada
  await como('admin', `select public.mlf_decidir_reserva($1, false, 'Manutenção')`, [novo]);
  assert.equal((await como('bia', `select motivo from public.mlf_reservas`))[0].motivo, 'Manutenção');
});

test('administração cadastra e edita usuários dentro da hierarquia', async () => {
  const criar = (quem, email, papel) => como(quem,
    `select public.mlf_criar_usuario('Rui Costa', '82999990000', '7a', 'inquilino', $1, $2) s`, [email, papel]).then((r) => r[0].s);
  const editar = (quem, alvo, email) => como(quem,
    `select public.mlf_editar_usuario($1, 'Nome Novo', '82911112222', '9', 'inquilino', $2)`, [id[alvo], email]);
  await assert.rejects(criar('ana', 'rui@teste.com', 'morador'), /restrito|não permite/);
  await assert.rejects(criar(null, 'rui@teste.com', 'morador'), /restrito|não permite/);
  await assert.rejects(criar('admin', 'rui@teste.com', 'admin'), /Só o administrador geral/);
  await assert.rejects(criar('geral', 'rui@teste.com', 'geral'), /Só o administrador geral/);
  await assert.rejects(criar('admin', 'ANA@teste.com', 'morador'), /já está cadastrado/);
  token.rui = (await entrar('rui@teste.com', await criar('admin', 'Rui@teste.com', 'morador'))).token;
  const [rui] = await como('rui', 'select * from public.mlf_meu_cadastro()');
  assert.deepEqual([rui.status, rui.papel, rui.trocar_senha, rui.apartamento], ['aprovado', 'morador', true, '7A']);
  id.rui = rui.id;
  await assert.rejects(editar('rui', 'rui', 'x@teste.com'), /restrito|não permite/);
  await assert.rejects(editar(null, 'rui', 'x@teste.com'), /restrito|não permite/);
  await assert.rejects(editar('admin', 'geral', 'x@teste.com'), /não pode ser alterado/);
  await assert.rejects(editar('admin', 'rui', 'ana@teste.com'), /já está cadastrado/);
  await editar('admin', 'rui', 'rui.novo@teste.com');
  await editar('geral', 'geral', 'geral@teste.com');
  assert.equal((await como('geral', 'select nome from public.mlf_meu_cadastro()'))[0].nome, 'Nome Novo');
});

test('definir administrador geral só funciona pelo SQL Editor e recupera o acesso', async () => {
  await assert.rejects(como('geral', `select public.mlf_int_definir_geral('ana@teste.com')`), /permission denied/);
  const definir = async (email) => (await db.query('select public.mlf_int_definir_geral($1) s', [email])).rows[0].s;
  assert.ok((await entrar('novo.geral@teste.com', await definir(' Novo.Geral@teste.com '))).token);
  const papel = async (q) => (await db.query('select papel from public.mlf_usuarios where id = $1', [id[q]])).rows[0].papel;
  assert.equal(await papel('geral'), 'admin');
  token.geral = (await entrar('geral@teste.com', await definir('geral@teste.com'))).token;
  assert.equal(await papel('geral'), 'geral');
});

test('níveis: permissões valem no banco e só o administrador geral as altera', async () => {
  const definir = (quem, nivel, perm, sim) => como(quem, `select public.mlf_definir_permissao($1, $2, $3)`, [nivel, perm, sim]);
  const minhas = async (quem) => (await como(quem, 'select p from public.mlf_minhas_permissoes() p')).map((r) => r.p).sort();
  assert.deepEqual(await minhas('ana'), ['registrar_ocorrencia', 'reservar', 'ver_camera', 'ver_documentos', 'ver_festas']); // proprietária
  assert.equal((await minhas('admin')).length, 11);
  assert.deepEqual(await minhas('leo'), []); // pendente
  await assert.rejects(definir('admin', 'proprietario', 'reservar', false), /Só o administrador geral/);
  await assert.rejects(definir('ana', 'proprietario', 'reservar', false), /Só o administrador geral/);
  for (const p of ['publicar_documentos', 'gerir_reservas', 'gerir_usuarios', 'gerir_cameras'])
    await assert.rejects(definir('geral', 'proprietario', p, true), /não pode receber/);

  for (const p of ['reservar', 'ver_camera', 'ver_documentos']) await definir('geral', 'proprietario', p, false);
  await assert.rejects(reservar('ana', await dia(20)), /não permite reservar/);
  for (const t of ['public.mlf_cameras', 'public.mlf_documentos', 'storage.objects'])
    assert.equal((await como('ana', `select * from ${t}`)).length, 0, t);
  for (const p of ['reservar', 'ver_camera', 'ver_documentos']) await definir('geral', 'proprietario', p, true);

  for (const p of ['publicar_documentos', 'gerir_usuarios', 'gerir_reservas']) await definir('geral', 'admin', p, false);
  await assert.rejects(como('admin', `insert into public.mlf_documentos (tipo, titulo, data_documento, caminho)
    values ('ata', 'Ata', '2026-01-01', 'z.pdf')`), /row-level security/);
  await assert.rejects(atualizar('admin', 'ana', 'bloqueado', 'morador'), /não permite gerir/);
  await assert.rejects(como('admin', `select public.mlf_decidir_reserva($1, true)`, [id.ana]), /não permite aprovar/);
  assert.equal((await como('admin', 'select * from public.mlf_usuarios')).length, 1);
  for (const p of ['publicar_documentos', 'gerir_usuarios', 'gerir_reservas']) await definir('geral', 'admin', p, true);
});

test('festas: administração cadastra, morador só vê as publicadas', async () => {
  const criar = (quem, titulo, link, publicada = true) => como(quem,
    `insert into public.mlf_festas (titulo, data, valor, link_pagamento, publicada) values ($1, '2027-06-24', 35.5, $2, $3)`, [titulo, link, publicada]);
  await criar('admin', 'São João', 'https://pagamento.exemplo/1');
  await criar('admin', 'Rascunho', null, false);
  await assert.rejects(criar('admin', 'Link ruim', 'javascript:alert(1)'), /check constraint/);
  await assert.rejects(criar('ana', 'Minha festa', null), /row-level security/);
  assert.deepEqual((await como('ana', 'select titulo from public.mlf_festas')).map((f) => f.titulo), ['São João']);
  assert.equal((await como('ana', "update public.mlf_festas set link_pagamento = 'https://golpe.exemplo' returning id")).length, 0);
  assert.equal((await como('ana', 'delete from public.mlf_festas returning id')).length, 0);
  assert.equal((await como('admin', 'select id from public.mlf_festas')).length, 2);
  for (const quem of ['leo', null]) assert.equal((await como(quem, 'select id from public.mlf_festas')).length, 0);
});

test('conector de câmera: código de uso único, publicação e desligamento', async () => {
  const gerar = (quem) => como(quem, `select public.mlf_gerar_codigo_camera('Garagem') c`).then((r) => r[0].c);
  const parear = (codigo) => como(null, `select public.mlf_parear_camera($1) t`, [codigo]).then((r) => r[0].t);
  const publicar = (t, url) => como(null, `select public.mlf_publicar_camera($1, $2, 'moradores', 's')`, [t, url]);
  const garagem = async (quem) => (await como(quem, `select id, url, visto_em from public.mlf_cameras where nome = 'Garagem'`));
  for (const quem of ['ana', null]) await assert.rejects(gerar(quem), /não permite configurar/);
  await assert.rejects(como('geral', 'select * from public.mlf_conectores'), /permission denied/);
  const codigo = await gerar('admin');
  assert.match(codigo, /^[A-HJ-NP-Z2-9]{8}$/);
  await assert.rejects(parear('AAAA2222'), /inválido ou vencido/);
  const chave = await parear(`${codigo.slice(0, 4).toLowerCase()}-${codigo.slice(4)}`);
  await assert.rejects(parear(codigo), /inválido ou vencido/);
  await assert.rejects(publicar('chave-falsa', 'https://a.exemplo/x.m3u8'), /CONECTOR_REMOVIDO/);
  await assert.rejects(publicar(chave, 'http://inseguro/x.m3u8'), /check constraint/);
  await publicar(chave, 'https://a.exemplo/x.m3u8');
  await publicar(chave, 'https://b.exemplo/x.m3u8');
  const [c, ...resto] = await garagem('ana');
  assert.equal(resto.length, 0);
  assert.equal(c.url, 'https://b.exemplo/x.m3u8');
  assert.ok(c.visto_em);
  await como('admin', 'delete from public.mlf_cameras where id = $1', [c.id]);
  await assert.rejects(publicar(chave, 'https://b.exemplo/x.m3u8'), /CONECTOR_REMOVIDO/);
  const velho = await gerar('admin');
  await db.exec(`update public.mlf_conectores set codigo_expira = now() where token_hash is null`);
  await assert.rejects(parear(velho), /inválido ou vencido/);
});

test('as últimas migrações podem ser executadas de novo sem refazer o que foi desmarcado', async () => {
  await db.exec(`delete from public.mlf_permissoes where nivel = 'dependente' and permissao = 'registrar_ocorrencia'`);
  for (const f of readdirSync(pasta).filter((n) => /ocorrencias|conector/.test(n)))
    await db.exec(readFileSync(new URL(f, pasta), 'utf8'));
  assert.equal((await db.query(`select 1 from public.mlf_permissoes where nivel = 'dependente' and permissao = 'registrar_ocorrencia'`)).rows.length, 0);
});

test('banco que tinha níveis, mas não festas, é completado', async () => {
  const nome = '20261227180000_mlf_niveis_festas.sql';
  const antigo = await criarBanco(nome);
  await antigo.exec(`drop table public.mlf_festas;
    delete from public.mlf_permissoes where permissao like '%festas' or (nivel = 'inquilino' and permissao = 'reservar');
    alter table public.mlf_permissoes drop constraint mlf_permissoes_validas;
    alter table public.mlf_permissoes add constraint mlf_permissoes_validas check (permissao not like '%festas');`);
  await antigo.exec(readFileSync(new URL(nome, pasta), 'utf8'));
  const { rows } = await antigo.query(`select count(*)::int n from public.mlf_permissoes where permissao like '%festas'`);
  assert.equal(rows[0].n, 5);
  assert.equal((await antigo.query(`select 1 from public.mlf_permissoes where nivel = 'inquilino' and permissao = 'reservar'`)).rows.length, 0);
});

test('livro de ocorrências: sigilo, anexos, resposta e permanência', async () => {
  const registrar = (quem, texto, anexos = []) => como(quem,
    `select public.mlf_registrar_ocorrencia($1, $2::jsonb) n`, [texto, JSON.stringify(anexos)]).then((r) => r[0].n);
  const guardar = (quem, nome) => como(quem, `insert into storage.objects (bucket_id, name) values ('mlf-ocorrencias', $1)`, [nome]);
  const provas = (quem) => como(quem, `select name from storage.objects where bucket_id = 'mlf-ocorrencias'`);
  const [foto, solta] = ['foto.jpg', 'solta.jpg'].map((n) => `${id.ana}/${n}`);
  await guardar('ana', foto);
  await guardar('ana', solta);
  await assert.rejects(guardar('bia', `${id.ana}/x.jpg`), /row-level security/);
  for (const quem of ['leo', null]) {
    await assert.rejects(guardar(quem, `${id.leo}/x.jpg`), /row-level security/);
    await assert.rejects(registrar(quem, 'Barulho depois das 22h'), /não permite registrar/);
  }
  await assert.rejects(registrar('ana', 'curto'), /pelo menos 10/);
  await assert.rejects(registrar('bia', 'Barulho depois das 22h', [{ caminho: foto, nome: 'x' }]), /Arquivo inválido/);
  await assert.rejects(registrar('ana', 'Barulho depois das 22h', Array(6).fill({ caminho: foto })), /até 5 arquivos/);
  await registrar('ana', 'Barulho depois das 22h', [{ caminho: foto, nome: 'foto.jpg' }]);

  // só a autora e a administração veem
  for (const [quem, n, p] of [['ana', 1, 2], ['admin', 1, 2], ['bia', 0, 0], ['leo', 0, 0], [null, 0, 0]]) {
    assert.equal((await como(quem, 'select * from public.mlf_ocorrencias')).length, n, quem);
    assert.equal((await como(quem, 'select * from public.mlf_ocorrencia_anexos')).length, n, quem);
    assert.equal((await provas(quem)).length, p, quem);
  }
  // prova registrada não pode ser apagada; a que sobrou, sim
  await como('ana', `delete from storage.objects where bucket_id = 'mlf-ocorrencias'`);
  assert.deepEqual((await provas('admin')).map((o) => o.name), [foto]);

  const [{ id: oc }] = await como('ana', 'select id from public.mlf_ocorrencias');
  const responder = (quem) => como(quem, `select public.mlf_responder_ocorrencia($1, 'resolvida', 'Morador avisado')`, [oc]);
  await assert.rejects(responder('ana'), /não permite responder/);
  await assert.rejects(como('ana', `update public.mlf_ocorrencias set status = 'resolvida'`), /permission denied/);
  await responder('admin');
  assert.equal((await como('ana', 'select resposta from public.mlf_ocorrencias'))[0].resposta, 'Morador avisado');
  for (let i = 0; i < 9; i++) await registrar('ana', 'Ocorrência repetida');
  await assert.rejects(registrar('ana', 'Ocorrência repetida'), /10 ocorrências/);
});

test('trocar o nível de uma pessoa', async () => {
  const nivel = (quem, alvo, n) => como(quem, `select public.mlf_definir_nivel($1, $2)`, [id[alvo], n]);
  await assert.rejects(nivel('ana', 'ana', 'admin'), /não permite gerir/);
  await assert.rejects(nivel('admin', 'ana', 'admin'), /Só o administrador geral/);
  await assert.rejects(nivel('geral', 'ana', 'geral'), /inválido/);
  await assert.rejects(nivel('admin', 'geral', 'inquilino'), /não pode ser alterado/);
  await nivel('admin', 'ana', 'dependente');
  await nivel('geral', 'ana', 'admin');
  assert.equal((await como('ana', 'select public.mlf_admin() a'))[0].a, true);
  await assert.rejects(nivel('admin', 'ana', 'inquilino'), /Só o administrador geral/);
  await nivel('geral', 'ana', 'proprietario');
  assert.equal((await como('ana', 'select public.mlf_admin() a'))[0].a, false);
});

test('administração exclui usuários dentro da hierarquia', async () => {
  const excluir = (quem, alvo) => como(quem, `select public.mlf_excluir_usuario($1)`, [id[alvo]]);
  await cadastrar('zeca', '808');
  await atualizar('admin', 'zeca', 'aprovado', 'morador', '808');
  await reservar('zeca', await dia(30));
  for (const quem of ['ana', 'zeca', null]) await assert.rejects(excluir(quem, 'zeca'), /não permite/);
  for (const quem of ['admin', 'geral']) await assert.rejects(excluir(quem, 'geral'), /não pode ser alterado/);
  await assert.rejects(excluir('admin', 'admin'), /não pode ser alterado/);
  await atualizar('geral', 'zeca', 'aprovado', 'admin', '808');
  await assert.rejects(excluir('admin', 'zeca'), /Só o administrador geral/);
  await excluir('geral', 'zeca');
  assert.equal((await db.query('select 1 from public.mlf_reservas where morador_id = $1', [id.zeca])).rows.length, 0);
  assert.equal((await como('zeca', 'select id from public.mlf_meu_cadastro()')).length, 0);
  assert.match((await entrar('zeca@teste.com', SENHA)).erro, /incorretos/);
  await cadastrar('zeca', '808'); // o e-mail fica livre para um novo cadastro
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
  assert.equal((await db.query(`select 1 from public.mlf_ocorrencias where nome = 'Pessoa Teste' and usuario_id is null`)).rows.length, 10);
});
