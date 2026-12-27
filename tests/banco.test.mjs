// Aplica a migração em um Postgres em memória e confere as permissões.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const pasta = new URL('../supabase/migrations/', import.meta.url);
const ADMIN = '00000000-0000-0000-0000-000000000001';
const ANA = '00000000-0000-0000-0000-000000000002';
const BIA = '00000000-0000-0000-0000-000000000003'; // mesmo apartamento da Ana
const LEO = '00000000-0000-0000-0000-000000000004'; // fica pendente
const FORA = '00000000-0000-0000-0000-000000000005'; // usuário de outro sistema
let db;

// Executa um comando como o Supabase faria para o usuário informado.
async function como(uid, sql, params = [], papel = 'authenticated') {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('teste.uid', $1, true)`, [uid ?? '']);
    await tx.exec(`set local role ${papel}`);
    return (await tx.query(sql, params)).rows;
  });
}
const dia = async (n) =>
  (await db.query(`select (public.mlf_hoje() + $1::int)::text d`, [n])).rows[0].d;
const reservar = (uid, data, n = 10) =>
  como(uid, `select public.mlf_reservar($1::date, $2::int) id`, [data, n]).then((r) => r[0].id);

before(async () => {
  db = new PGlite();
  // Imitação mínima do que o Supabase já traz pronto.
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; create schema storage;
    grant usage on schema public, auth, storage to anon, authenticated;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('teste.uid', true), '')::uuid $$;
    create table storage.buckets (id text primary key, name text, public boolean,
      file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text);
    alter table storage.objects enable row level security;
    grant all on storage.objects to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
  `);
  for (const f of readdirSync(pasta).sort()) await db.exec(readFileSync(new URL(f, pasta), 'utf8'));

  const pessoas = [[ADMIN, '101'], [ANA, '202'], [BIA, '202'], [LEO, '303']];
  for (const [id, apto] of pessoas) {
    await db.query(`insert into auth.users values ($1, $2)`, [id, `${id}@teste`]);
    await como(id, `select public.mlf_cadastrar('Pessoa Teste', '82999990000', $1, 'proprietario')`, [apto]);
  }
  await db.query(`insert into auth.users values ($1, 'fora@teste')`, [FORA]);
  await db.query(`update public.mlf_moradores set status='aprovado', papel='admin' where id=$1`, [ADMIN]);
  for (const [id, apto] of [[ANA, '202'], [BIA, '202']])
    await como(ADMIN, `select public.mlf_atualizar_morador($1, 'aprovado', 'morador', $2)`, [id, apto]);
  await como(ADMIN, `insert into public.mlf_documentos (tipo, titulo, data_documento, caminho)
                     values ('regimento', 'Regimento interno', '2026-01-01', 'a.pdf')`);
  await como(ADMIN, `insert into public.mlf_cameras (nome, url) values ('Frente', 'https://exemplo/x.m3u8')`);
  await como(ADMIN, `insert into storage.objects (bucket_id, name) values ('mlf-documentos', 'a.pdf')`);
});

test('quem não foi aprovado não vê documentos, câmera, arquivos nem agenda', async () => {
  for (const uid of [LEO, FORA])
    for (const t of ['public.mlf_documentos', 'public.mlf_cameras', 'public.mlf_configuracoes', 'storage.objects'])
      assert.equal((await como(uid, `select * from ${t}`)).length, 0, `${uid} ${t}`);
  await assert.rejects(reservar(LEO, await dia(5)), /ainda não foi aprovado/);
});

test('visitante sem login não acessa nada', async () => {
  for (const t of ['moradores', 'documentos', 'reservas', 'configuracoes', 'cameras'])
    await assert.rejects(como(null, `select * from public.mlf_${t}`, [], 'anon'), /permission denied/);
  await assert.rejects(como(null, `select public.mlf_hoje()`, [], 'anon'), /permission denied/);
});

test('morador aprovado lê conteúdo, mas não altera', async () => {
  for (const t of ['public.mlf_documentos', 'public.mlf_cameras', 'storage.objects'])
    assert.equal((await como(ANA, `select * from ${t}`)).length, 1);
  assert.equal((await como(ANA, `select * from public.mlf_moradores`)).length, 1);
  await assert.rejects(como(ANA, `update public.mlf_moradores set papel='admin'`), /permission denied/);
  await assert.rejects(
    como(ANA, `select public.mlf_atualizar_morador($1, 'aprovado', 'admin', '202')`, [ANA]), /restrito/);
  await assert.rejects(
    como(ANA, `insert into public.mlf_cameras (nome, url) values ('x1', 'https://x')`), /row-level security/);
  await assert.rejects(
    como(ANA, `insert into storage.objects (bucket_id, name) values ('mlf-documentos', 'b')`), /row-level security/);
  assert.equal((await como(ANA, `delete from public.mlf_documentos returning id`)).length, 0);
  assert.equal((await como(ANA, `update public.mlf_configuracoes set salao_capacidade=1 returning id`)).length, 0);
});

test('cadastro aprovado não pode trocar de apartamento sozinho', async () => {
  await assert.rejects(
    como(ANA, `select public.mlf_cadastrar('Ana Silva', '82999990000', '999', 'inquilino')`), /já foi analisado/);
});

test('ciclo da reserva: regras, conflito, limite, decisão e cancelamento', async () => {
  const [d1, d5, d6, d400] = await Promise.all([1, 5, 6, 400].map(dia));
  await assert.rejects(reservar(ANA, d1), /antecedência/);
  await assert.rejects(reservar(ANA, d400), /até 90 dias/);
  await assert.rejects(reservar(ANA, d5, 51), /até 50 pessoas/);

  const id = await reservar(ANA, d5);
  await assert.rejects(reservar(ADMIN, d5), /já está reservada/);
  await assert.rejects(reservar(BIA, d6), /limite/);
  assert.equal((await como(BIA, `select * from public.mlf_reservas`)).length, 0);
  assert.deepEqual(
    await como(BIA, `select data::text, status from public.mlf_datas_ocupadas($1, $2)`, [d1, d6]),
    [{ data: d5, status: 'pendente' }]);

  await assert.rejects(como(ANA, `select public.mlf_decidir_reserva($1, true)`, [id]), /restrito/);
  await como(ADMIN, `select public.mlf_decidir_reserva($1, true)`, [id]);
  await assert.rejects(como(BIA, `select public.mlf_cancelar_reserva($1)`, [id]), /não pode ser cancelada/);
  await como(ANA, `select public.mlf_cancelar_reserva($1)`, [id]);
  const novo = await reservar(BIA, d5); // a data foi liberada
  await como(ADMIN, `select public.mlf_decidir_reserva($1, false, 'Manutenção')`, [novo]);
  assert.equal((await como(BIA, `select motivo from public.mlf_reservas`))[0].motivo, 'Manutenção');
});

test('último administrador não perde o acesso', async () => {
  await assert.rejects(como(ADMIN, `select public.mlf_excluir_meu_cadastro()`), /outro administrador/);
  await assert.rejects(
    como(ADMIN, `select public.mlf_atualizar_morador($1, 'bloqueado', 'admin', '101')`, [ADMIN]), /próprio acesso/);
});

test('morador bloqueado perde o acesso e não se recadastra', async () => {
  await como(ADMIN, `select public.mlf_atualizar_morador($1, 'bloqueado', 'morador', '202')`, [BIA]);
  assert.equal((await como(BIA, `select * from public.mlf_cameras`)).length, 0);
  assert.equal((await como(BIA, `select * from public.mlf_reservas`)).length, 0);
  await assert.rejects(como(BIA, `select public.mlf_excluir_meu_cadastro()`), /administração/);
  await assert.rejects(
    como(BIA, `select public.mlf_cadastrar('Bia Souza', '82999990000', '202', 'inquilino')`), /já foi analisado/);
});
