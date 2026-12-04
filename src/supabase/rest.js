'use strict';
// Cliente mínimo de la API REST de Supabase (PostgREST) usando fetch y la llave service_role.
const { config } = require('../config');

class ErrorBD extends Error {
  constructor(mensaje, codigo, detalle) {
    super(mensaje);
    this.codigo = codigo;
    this.detalle = detalle;
  }
}

function valorFiltro(v) {
  if (v === null) return 'null';
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

function valorLista(v) {
  const s = valorFiltro(v);
  return /[,()"\s]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s;
}

async function peticion(metodo, ruta, { cuerpo, prefer, query } = {}) {
  const url = new URL(`${config.supabaseUrl}/rest/v1/${ruta}`);
  if (query) for (const [k, v] of query) url.searchParams.append(k, v);
  const cabeceras = {
    apikey: config.supabaseServiceKey,
    Authorization: `Bearer ${config.supabaseServiceKey}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (prefer) cabeceras.Prefer = prefer;
  const r = await fetch(url, { method: metodo, headers: cabeceras, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) });
  const texto = await r.text();
  let datos = null;
  if (texto) {
    try { datos = JSON.parse(texto); } catch { datos = texto; }
  }
  if (!r.ok) {
    const msg = (datos && datos.message) || `Error de base de datos (${r.status})`;
    throw new ErrorBD(msg, datos && datos.code, datos && (datos.details || datos.hint));
  }
  return datos;
}

class Consulta {
  constructor(tabla, metodo = 'GET') {
    this.tabla = tabla;
    this.metodo = metodo;
    this.query = [];
    this.cuerpo = undefined;
    this.prefer = [];
    this.modoUnico = null; // 'single' | 'maybe'
  }
  select(cols = '*') { this.query.push(['select', cols.replace(/\s+/g, '')]); return this; }
  filtro(col, op, v) { this.query.push([col, `${op}.${valorFiltro(v)}`]); return this; }
  eq(c, v) { return this.filtro(c, 'eq', v); }
  neq(c, v) { return this.filtro(c, 'neq', v); }
  gt(c, v) { return this.filtro(c, 'gt', v); }
  gte(c, v) { return this.filtro(c, 'gte', v); }
  lt(c, v) { return this.filtro(c, 'lt', v); }
  lte(c, v) { return this.filtro(c, 'lte', v); }
  is(c, v) { return this.filtro(c, 'is', v); }
  ilike(c, patron) { return this.filtro(c, 'ilike', patron.replace(/%/g, '*')); }
  in(c, lista) {
    this.query.push([c, `in.(${(lista || []).map(valorLista).join(',')})`]);
    if (!lista || lista.length === 0) this.vacio = true;
    return this;
  }
  or(expr) { this.query.push(['or', `(${expr})`]); return this; }
  order(col, { asc = true } = {}) { this.query.push(['order', `${col}.${asc ? 'asc' : 'desc'}`]); return this; }
  limit(n) { this.query.push(['limit', String(n)]); return this; }
  single() { this.modoUnico = 'single'; return this; }
  maybeSingle() { this.modoUnico = 'maybe'; return this; }

  async ejecutar() {
    if (this.vacio && this.metodo === 'GET') return this.modoUnico ? null : [];
    if (this.metodo !== 'GET' && !this.query.some(([k]) => k === 'select')) this.query.push(['select', '*']);
    const datos = await peticion(this.metodo, this.tabla, {
      cuerpo: this.cuerpo,
      query: this.query,
      prefer: this.prefer.join(',') || undefined,
    });
    const filas = Array.isArray(datos) ? datos : datos ? [datos] : [];
    if (this.modoUnico === 'single') {
      if (filas.length !== 1) throw new ErrorBD('Registro no encontrado.', 'PGRST116');
      return filas[0];
    }
    if (this.modoUnico === 'maybe') return filas[0] || null;
    return filas;
  }
  then(ok, err) { return this.ejecutar().then(ok, err); }
  catch(err) { return this.ejecutar().catch(err); }
}

const db = {
  from(tabla) { return new Consulta(tabla, 'GET'); },
  insert(tabla, filas, { upsert = false, onConflict, ignorarDuplicados = false } = {}) {
    const q = new Consulta(tabla, 'POST');
    q.cuerpo = filas;
    q.prefer.push('return=representation');
    if (upsert) q.prefer.push(ignorarDuplicados ? 'resolution=ignore-duplicates' : 'resolution=merge-duplicates');
    if (onConflict) q.query.push(['on_conflict', onConflict]);
    return q;
  },
  update(tabla, cambios) {
    const q = new Consulta(tabla, 'PATCH');
    q.cuerpo = cambios;
    q.prefer.push('return=representation');
    return q;
  },
  delete(tabla) {
    const q = new Consulta(tabla, 'DELETE');
    q.prefer.push('return=representation');
    return q;
  },
  async rpc(funcion, args = {}) {
    return peticion('POST', `rpc/${funcion}`, { cuerpo: args });
  },
};

module.exports = { db, ErrorBD };
