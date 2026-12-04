'use strict';
/*
 * SOLO PARA PRUEBAS. Simula las partes de Supabase que usa GoodCrew (PostgREST, Auth y Storage)
 * y la API de OpenAI, sobre un PostgreSQL local al que se conecta con psql.
 *   PGHOST, PGPORT, PGUSER, PGDATABASE: conexión a la base de pruebas.
 *   MOCK_PORT: puerto (por defecto 54321).
 *   GET /__correos devuelve los correos "enviados" por Auth.
 */
const http = require('node:http');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');

const PUERTO = Number(process.env.MOCK_PORT || 54321);
const BASE = `http://localhost:${PUERTO}`;
const correos = [];
const archivos = new Map();
const tokensVerif = new Map(); // token -> { id, tipo }
const tokensAcceso = new Map(); // access_token -> id
let openaiModo = 'ok'; // ok | falla | invalido
let openaiUltimo = null;

function psql(sql) {
  return new Promise((resolve, reject) => {
    execFile('psql', ['-X', '-At', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', '-c', sql], { maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        const m = (stderr || '').match(/ERROR:\s+([0-9A-Z]{5}):\s*([^\n]*)/);
        const e = new Error(m ? m[2] : stderr || err.message);
        e.code = m ? m[1] : 'XX000';
        e.sql = sql;
        reject(e);
      } else resolve(stdout.trim());
    });
  });
}

const lit = (v) => (v === null || v === undefined ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`);
const ident = (s) => {
  if (!/^[a-z_][a-z0-9_]*$/i.test(s)) throw Object.assign(new Error('identificador inválido ' + s), { code: '42601' });
  return `"${s}"`;
};

function separarNivelSuperior(s) {
  const out = [];
  let prof = 0, comillas = false, actual = '';
  for (const ch of s) {
    if (ch === '"') comillas = !comillas;
    if (!comillas && ch === '(') prof++;
    if (!comillas && ch === ')') prof--;
    if (!comillas && prof === 0 && ch === ',') { out.push(actual); actual = ''; continue; }
    actual += ch;
  }
  if (actual) out.push(actual);
  return out;
}

function condicion(col, expr) {
  const i = expr.indexOf('.');
  const op = expr.slice(0, i);
  const v = expr.slice(i + 1);
  const c = ident(col);
  switch (op) {
    case 'eq': return `${c} = ${lit(v)}`;
    case 'neq': return `${c} <> ${lit(v)}`;
    case 'gt': return `${c} > ${lit(v)}`;
    case 'gte': return `${c} >= ${lit(v)}`;
    case 'lt': return `${c} < ${lit(v)}`;
    case 'lte': return `${c} <= ${lit(v)}`;
    case 'ilike': return `${c}::text ILIKE ${lit(v.replace(/\*/g, '%'))}`;
    case 'is': return `${c} IS ${v === 'null' ? 'NULL' : v === 'true' ? 'TRUE' : 'FALSE'}`;
    case 'in': {
      const items = separarNivelSuperior(v.replace(/^\(|\)$/g, '')).map((x) => x.replace(/^"|"$/g, '').replace(/\\"/g, '"'));
      return items.length ? `${c} IN (${items.map(lit).join(',')})` : 'FALSE';
    }
    default: throw Object.assign(new Error('operador no soportado ' + op), { code: '42601' });
  }
}

function construirWhere(params) {
  const conds = [];
  for (const [k, v] of params) {
    if (['select', 'order', 'limit', 'on_conflict'].includes(k)) continue;
    if (k === 'or') {
      const partes = separarNivelSuperior(v.replace(/^\(|\)$/g, '')).map((p) => {
        const i = p.indexOf('.');
        return condicion(p.slice(0, i), p.slice(i + 1));
      });
      conds.push(`(${partes.join(' OR ')})`);
    } else conds.push(condicion(k, v));
  }
  return conds.length ? ' WHERE ' + conds.join(' AND ') : '';
}

async function rest(req, res, ruta, params, cuerpo) {
  if (ruta.startsWith('rpc/')) {
    const fn = ident(ruta.slice(4));
    const args = Object.entries(cuerpo || {}).map(([k, v]) => `${ident(k)} := ${typeof v === 'object' && v !== null ? lit(JSON.stringify(v)) : lit(v)}`);
    const out = await psql(`SELECT (${fn}(${args.join(', ')}))::text`);
    return enviar(res, 200, out === '' ? 'null' : out);
  }
  const tabla = ident(ruta);
  const select = (params.get('select') || '*').split(',').map((c) => (c === '*' ? '*' : ident(c))).join(', ');
  const where = construirWhere(params);
  if (req.method === 'GET') {
    let sql = `SELECT ${select} FROM ${tabla}${where}`;
    const orden = params.getAll('order');
    if (orden.length) sql += ' ORDER BY ' + orden.join(',').split(',').map((o) => { const [c, d] = o.split('.'); return `${ident(c)} ${d === 'desc' ? 'DESC' : 'ASC'}`; }).join(', ');
    if (params.get('limit')) sql += ` LIMIT ${Number(params.get('limit'))}`;
    const out = await psql(`SELECT coalesce(json_agg(t), '[]') FROM (${sql}) t`);
    return enviar(res, 200, out);
  }
  if (req.method === 'POST') {
    const filas = Array.isArray(cuerpo) ? cuerpo : [cuerpo];
    const cols = [...new Set(filas.flatMap((f) => Object.keys(f)))];
    const prefer = req.headers.prefer || '';
    let sql = `INSERT INTO ${tabla} (${cols.map(ident).join(',')}) SELECT ${cols.map(ident).join(',')} FROM json_populate_recordset(NULL::${tabla}, ${lit(JSON.stringify(filas))})`;
    if (prefer.includes('resolution=')) {
      const conflicto = params.get('on_conflict');
      if (!conflicto) throw Object.assign(new Error('on_conflict requerido en el simulador'), { code: '42601' });
      const claves = conflicto.split(',');
      const resto = cols.filter((c) => !claves.includes(c));
      sql += ` ON CONFLICT (${claves.map(ident).join(',')}) ` + (prefer.includes('ignore-duplicates') || resto.length === 0 ? 'DO NOTHING' : `DO UPDATE SET ${resto.map((c) => `${ident(c)} = EXCLUDED.${ident(c)}`).join(', ')}`);
    }
    const out = await psql(`WITH r AS (${sql} RETURNING *) SELECT coalesce(json_agg(r), '[]') FROM r`);
    return enviar(res, 201, out);
  }
  if (req.method === 'PATCH') {
    const cols = Object.keys(cuerpo);
    const sql = `UPDATE ${tabla} SET (${cols.map(ident).join(',')}) = (SELECT ${cols.map(ident).join(',')} FROM json_populate_record(NULL::${tabla}, ${lit(JSON.stringify(cuerpo))}))${where}`;
    const out = await psql(`WITH r AS (${sql} RETURNING *) SELECT coalesce(json_agg(r), '[]') FROM r`);
    return enviar(res, 200, out);
  }
  if (req.method === 'DELETE') {
    const out = await psql(`WITH r AS (DELETE FROM ${tabla}${where} RETURNING *) SELECT coalesce(json_agg(r), '[]') FROM r`);
    return enviar(res, 200, out);
  }
  return enviar(res, 405, '{}');
}

function enviar(res, estado, cuerpo, tipo = 'application/json') {
  res.writeHead(estado, { 'Content-Type': tipo });
  res.end(typeof cuerpo === 'string' || Buffer.isBuffer(cuerpo) ? cuerpo : JSON.stringify(cuerpo));
}

async function usuarioPorEmail(email) {
  const out = await psql(`SELECT row_to_json(u) FROM auth.users u WHERE lower(email) = lower(${lit(email)})`);
  return out ? JSON.parse(out) : null;
}
async function usuarioPorId(id) {
  const out = await psql(`SELECT row_to_json(u) FROM auth.users u WHERE id = ${lit(id)}`);
  return out ? JSON.parse(out) : null;
}
const publico = (u) => ({ id: u.id, email: u.email, email_confirmed_at: u.email_confirmed_at, identities: [{ id: u.id }] });

function enlaceVerificacion(id, tipo, redirigir) {
  const t = crypto.randomBytes(16).toString('hex');
  tokensVerif.set(t, { id, tipo });
  return `${BASE}/auth/v1/verify?token=${t}&type=${tipo}&redirect_to=${encodeURIComponent(redirigir || '')}`;
}
function emitirAcceso(id) {
  const t = 'acc_' + crypto.randomBytes(16).toString('hex');
  tokensAcceso.set(t, id);
  return t;
}

async function authApi(req, res, ruta, params, cuerpo) {
  const errorAuth = (estado, codigo, msg) => enviar(res, estado, { error_code: codigo, msg });
  if (ruta === 'signup' && req.method === 'POST') {
    if (await usuarioPorEmail(cuerpo.email)) return enviar(res, 200, { id: crypto.randomUUID(), email: cuerpo.email, identities: [] });
    if (!cuerpo.password || cuerpo.password.length < 6) return errorAuth(422, 'weak_password', 'Password should be at least 6 characters');
    const out = await psql(`INSERT INTO auth.users (email, encrypted_password) VALUES (${lit(cuerpo.email)}, crypt(${lit(cuerpo.password)}, gen_salt('bf'))) RETURNING row_to_json(auth.users.*)`);
    const u = JSON.parse(out.split('\n')[0]);
    correos.push({ para: u.email, tipo: 'signup', enlace: enlaceVerificacion(u.id, 'signup', params.get('redirect_to')) });
    return enviar(res, 200, publico(u));
  }
  if (ruta === 'resend' && req.method === 'POST') {
    const u = await usuarioPorEmail(cuerpo.email);
    if (u && !u.email_confirmed_at) correos.push({ para: u.email, tipo: 'signup', enlace: enlaceVerificacion(u.id, 'signup', params.get('redirect_to')) });
    return enviar(res, 200, {});
  }
  if (ruta === 'token' && req.method === 'POST') {
    const out = await psql(`SELECT row_to_json(u) FROM auth.users u WHERE lower(email) = lower(${lit(cuerpo.email)}) AND encrypted_password = crypt(${lit(cuerpo.password)}, encrypted_password)`);
    if (!out) return errorAuth(400, 'invalid_credentials', 'Invalid login credentials');
    const u = JSON.parse(out);
    if (!u.email_confirmed_at) return errorAuth(400, 'email_not_confirmed', 'Email not confirmed');
    return enviar(res, 200, { access_token: emitirAcceso(u.id), user: publico(u) });
  }
  if (ruta === 'recover' && req.method === 'POST') {
    const u = await usuarioPorEmail(cuerpo.email);
    if (u) correos.push({ para: u.email, tipo: 'recovery', enlace: enlaceVerificacion(u.id, 'recovery', params.get('redirect_to')) });
    return enviar(res, 200, {});
  }
  if (ruta === 'invite' && req.method === 'POST') {
    let u = await usuarioPorEmail(cuerpo.email);
    if (u) return errorAuth(422, 'email_exists', 'A user with this email address has already been registered');
    const out = await psql(`INSERT INTO auth.users (email) VALUES (${lit(cuerpo.email)}) RETURNING row_to_json(auth.users.*)`);
    u = JSON.parse(out.split('\n')[0]);
    correos.push({ para: u.email, tipo: 'invite', enlace: enlaceVerificacion(u.id, 'invite', params.get('redirect_to')) });
    return enviar(res, 200, publico(u));
  }
  if (ruta === 'verify' && req.method === 'GET') {
    const info = tokensVerif.get(params.get('token'));
    const destino = params.get('redirect_to') || BASE;
    if (!info) {
      res.writeHead(303, { Location: `${destino}#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired` });
      return res.end();
    }
    tokensVerif.delete(params.get('token'));
    await psql(`UPDATE auth.users SET email_confirmed_at = coalesce(email_confirmed_at, now()) WHERE id = ${lit(info.id)}`);
    res.writeHead(303, { Location: `${destino}#access_token=${emitirAcceso(info.id)}&type=${info.tipo}` });
    return res.end();
  }
  if (ruta === 'verify' && req.method === 'POST') {
    const info = tokensVerif.get(cuerpo.token_hash);
    if (!info) return errorAuth(403, 'otp_expired', 'Token has expired or is invalid');
    tokensVerif.delete(cuerpo.token_hash);
    await psql(`UPDATE auth.users SET email_confirmed_at = coalesce(email_confirmed_at, now()) WHERE id = ${lit(info.id)}`);
    return enviar(res, 200, { access_token: emitirAcceso(info.id), user: publico(await usuarioPorId(info.id)) });
  }
  if (ruta === 'user') {
    const tok = (req.headers.authorization || '').replace('Bearer ', '');
    const id = tokensAcceso.get(tok);
    if (!id) return errorAuth(401, 'bad_jwt', 'invalid JWT');
    if (req.method === 'PUT' && cuerpo.password) {
      if (cuerpo.password.length < 6) return errorAuth(422, 'weak_password', 'Password should be at least 6 characters');
      await psql(`UPDATE auth.users SET encrypted_password = crypt(${lit(cuerpo.password)}, gen_salt('bf')), email_confirmed_at = coalesce(email_confirmed_at, now()) WHERE id = ${lit(id)}`);
    }
    return enviar(res, 200, publico(await usuarioPorId(id)));
  }
  const mAdmin = ruta.match(/^admin\/users\/([0-9a-f-]+)$/);
  if (mAdmin && req.method === 'DELETE') {
    await psql(`DELETE FROM auth.users WHERE id = ${lit(mAdmin[1])}`);
    return enviar(res, 200, {});
  }
  return errorAuth(404, 'not_found', 'ruta no simulada: ' + ruta);
}

// Simula a OpenAI: reparte a los alias en "serpiente" según el promedio que recibe.
function openaiApi(req, res, cuerpo) {
  openaiUltimo = cuerpo;
  if (openaiModo === 'falla') return enviar(res, 429, { error: { message: 'Rate limit (simulado)' } });
  const texto = cuerpo.messages.map((m) => m.content).join('\n');
  const datos = JSON.parse(texto.slice(texto.indexOf('<<DATOS>>') + 9, texto.indexOf('<</DATOS>>')));
  const tamanos = datos.tamanos_equipos;
  const ordenados = [...datos.estudiantes].sort((a, b) => {
    const p = (e) => { const vs = Object.values(e.duras_actual || {}).concat(Object.values(e.blandas || {})).filter((x) => typeof x === 'number'); return vs.length ? vs.reduce((s, x) => s + x, 0) / vs.length : 50; };
    return p(b) - p(a);
  });
  const equipos = tamanos.map(() => []);
  let i = 0, dir = 1;
  for (const e of ordenados) {
    while (equipos[i].length >= tamanos[i]) { i += dir; if (i >= equipos.length || i < 0) { dir *= -1; i += dir; } }
    equipos[i].push(e.alias);
    i += dir;
    if (i >= equipos.length || i < 0) { dir *= -1; i += dir; }
  }
  if (openaiModo === 'invalido') equipos[0].push(equipos[1][0]);
  const contenido = JSON.stringify({ equipos: equipos.map((a, k) => ({ numero: k + 1, integrantes: a, justificacion: 'Reparto equilibrado (simulado).' })) });
  return enviar(res, 200, { choices: [{ message: { role: 'assistant', content: contenido } }] });
}

const servidor = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, BASE);
    const trozos = [];
    for await (const c of req) trozos.push(c);
    const crudo = Buffer.concat(trozos);
    const esJson = (req.headers['content-type'] || '').includes('json');
    const cuerpo = esJson && crudo.length ? JSON.parse(crudo.toString()) : null;
    const p = url.pathname;
    if (p === '/__correos') return enviar(res, 200, correos);
    if (p === '/__openai_ultimo') return enviar(res, 200, openaiUltimo || {});
    if (p === '/__openai') { openaiModo = url.searchParams.get('modo') || 'ok'; return enviar(res, 200, { openaiModo }); }
    if (p.startsWith('/rest/v1/')) return await rest(req, res, p.slice(9), url.searchParams, cuerpo);
    if (p.startsWith('/auth/v1/')) return await authApi(req, res, p.slice(9), url.searchParams, cuerpo || {});
    if (p.startsWith('/openai/v1/chat/completions')) return openaiApi(req, res, cuerpo);
    if (p.startsWith('/storage/v1/object/')) {
      const ruta = decodeURIComponent(p.slice('/storage/v1/object/'.length));
      if (req.method === 'POST' || req.method === 'PUT') { archivos.set(ruta, { datos: crudo, tipo: req.headers['content-type'] }); return enviar(res, 200, { Key: ruta }); }
      if (req.method === 'GET') { const a = archivos.get(ruta); return a ? enviar(res, 200, a.datos, a.tipo) : enviar(res, 404, { error: 'not found' }); }
      if (req.method === 'DELETE') { for (const pre of (cuerpo && cuerpo.prefixes) || []) archivos.delete(`${ruta}/${pre}`); return enviar(res, 200, []); }
    }
    enviar(res, 404, { message: 'no simulado' });
  } catch (e) {
    const estado = e.code === '23505' ? 409 : e.code === 'P0001' ? 400 : e.code === '42601' ? 400 : 400;
    if (!['23505', 'P0001', '23514'].includes(e.code)) console.error('[mock]', e.code, e.message, e.sql ? e.sql.slice(0, 300) : '');
    enviar(res, estado, { code: e.code, message: e.message });
  }
});

servidor.listen(PUERTO, () => console.log(`Simulador de Supabase en ${BASE}`));
