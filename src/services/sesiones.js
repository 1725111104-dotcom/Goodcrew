'use strict';
// Sesiones propias del servidor (tabla sesiones_abiertas). La cookie guarda un token aleatorio y la base solo su hash.
const crypto = require('node:crypto');
const { db } = require('../supabase/rest');
const { config } = require('../config');
const { sha256 } = require('../logic/validacion');

const COOKIE = 'gc_sesion';

async function crearSesion(res, idUsuario) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expira = new Date(Date.now() + config.horasSesion * 3600 * 1000);
  await db.insert('sesiones_abiertas', { token: sha256(token), id_usuario: idUsuario, fecha_expiracion: expira.toISOString() });
  res.ponerCookie(COOKIE, token, { maxAge: config.horasSesion * 3600 });
  return token;
}

async function cargarSesion(cookies) {
  const token = cookies[COOKIE];
  if (!token || token.length > 100) return null;
  const s = await db.from('sesiones_abiertas').select('id_sesion,id_usuario,fecha_expiracion').eq('token', sha256(token)).maybeSingle();
  if (!s) return null;
  if (new Date(s.fecha_expiracion) < new Date()) {
    await db.delete('sesiones_abiertas').eq('id_sesion', s.id_sesion);
    return null;
  }
  const usuario = await db.from('usuarios').select('*').eq('id_usuario', s.id_usuario).maybeSingle();
  if (!usuario || usuario.estado !== 'activo') {
    // RF-81: una cuenta inactiva pierde el acceso aunque tuviera sesión abierta.
    await db.delete('sesiones_abiertas').eq('id_sesion', s.id_sesion);
    return null;
  }
  return { token, usuario, csrf: tokenCsrf(token) };
}

async function cerrarSesion(cookies, res) {
  const token = cookies[COOKIE];
  if (token) await db.delete('sesiones_abiertas').eq('token', sha256(token)).catch(() => {});
  res.borrarCookie(COOKIE);
}

async function cerrarSesionesDe(idUsuario) {
  await db.delete('sesiones_abiertas').eq('id_usuario', idUsuario);
}

async function limpiarExpiradas() {
  await db.delete('sesiones_abiertas').lt('fecha_expiracion', new Date().toISOString());
}

function tokenCsrf(tokenSesion) {
  return crypto.createHmac('sha256', config.secretoSesion).update('csrf:' + tokenSesion).digest('base64url').slice(0, 32);
}

function csrfValido(sesion, valor) {
  if (!sesion || typeof valor !== 'string') return false;
  const a = Buffer.from(sesion.csrf);
  const b = Buffer.from(valor);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { COOKIE, crearSesion, cargarSesion, cerrarSesion, cerrarSesionesDe, limpiarExpiradas, csrfValido };
