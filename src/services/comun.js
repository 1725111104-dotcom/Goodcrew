'use strict';
// Utilidades compartidas por los servicios.
const { db } = require('../supabase/rest');

// Error de una regla de negocio: su mensaje se muestra al usuario.
class ErrorNegocio extends Error {
  constructor(mensaje, campo) {
    super(mensaje);
    this.campo = campo;
  }
}

const mapaPor = (filas, clave) => new Map((filas || []).map((f) => [f[clave], f]));

function agruparPor(filas, clave) {
  const m = new Map();
  for (const f of filas || []) {
    const k = typeof clave === 'function' ? clave(f) : f[clave];
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(f);
  }
  return m;
}

const unicos = (xs) => [...new Set(xs.filter((x) => x !== null && x !== undefined))];

async function usuariosPorIds(ids) {
  const lista = unicos(ids);
  if (!lista.length) return new Map();
  const filas = await db.from('usuarios').select('id_usuario,nombre,apellidos,email,rol,disciplina,foto,estado,frase,color_principal,color_secundario,fecha_registro,telefono').in('id_usuario', lista);
  return mapaPor(filas, 'id_usuario');
}

function nombreCompleto(u) {
  if (!u) return '';
  return `${u.nombre} ${u.apellidos}`.trim();
}

function nombreCorto(u) {
  if (!u) return '';
  const ap = (u.apellidos || '').split(/\s+/)[0] || '';
  return `${u.nombre} ${ap}`.trim();
}

function nombreDocente(u) {
  return u ? `Prof. ${nombreCorto(u)}` : '';
}

function iniciales(u) {
  if (!u) return '?';
  const a = (u.nombre || '?')[0] || '';
  const b = (u.apellidos || '')[0] || '';
  return (a + b).toUpperCase();
}

module.exports = { ErrorNegocio, mapaPor, agruparPor, unicos, usuariosPorIds, nombreCompleto, nombreCorto, nombreDocente, iniciales };
