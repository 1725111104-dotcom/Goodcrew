'use strict';
// Cliente mínimo de Supabase Auth (GoTrue): registro, verificación, inicio de sesión y recuperación por correo.
const { config } = require('../config');

class ErrorAuth extends Error {
  constructor(mensaje, codigo, estado) {
    super(mensaje);
    this.codigo = codigo;
    this.estado = estado;
  }
}

async function llamar(metodo, ruta, { cuerpo, token, admin = false, query } = {}) {
  const url = new URL(`${config.supabaseUrl}/auth/v1/${ruta}`);
  if (query) for (const [k, v] of Object.entries(query)) if (v) url.searchParams.set(k, v);
  const llave = admin ? config.supabaseServiceKey : config.supabaseAnonKey;
  const r = await fetch(url, {
    method: metodo,
    headers: {
      apikey: llave,
      Authorization: `Bearer ${token || llave}`,
      'Content-Type': 'application/json',
    },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const texto = await r.text();
  let datos = {};
  if (texto) {
    try { datos = JSON.parse(texto); } catch { datos = { msg: texto }; }
  }
  if (!r.ok) {
    const codigo = datos.error_code || datos.code || datos.error || '';
    const msg = datos.msg || datos.message || datos.error_description || 'Error de autenticación';
    throw new ErrorAuth(msg, String(codigo), r.status);
  }
  return datos;
}

const usuarioDe = (d) => (d && d.user ? d.user : d && d.id ? d : null);

const auth = {
  async registrar(email, password, redirigirA) {
    const d = await llamar('POST', 'signup', { cuerpo: { email, password }, query: { redirect_to: redirigirA } });
    const u = usuarioDe(d);
    if (!u || !u.id) throw new ErrorAuth('No se pudo crear la cuenta.', 'signup_failed', 500);
    // Supabase devuelve un usuario sin identidades cuando el correo ya estaba registrado.
    if (Array.isArray(u.identities) && u.identities.length === 0) {
      throw new ErrorAuth('El correo ya está registrado.', 'user_already_exists', 422);
    }
    return u;
  },
  async iniciarSesion(email, password) {
    const d = await llamar('POST', 'token', { cuerpo: { email, password }, query: { grant_type: 'password' } });
    return { tokenAcceso: d.access_token, usuario: d.user };
  },
  async reenviarVerificacion(email, redirigirA) {
    await llamar('POST', 'resend', { cuerpo: { type: 'signup', email }, query: { redirect_to: redirigirA } });
  },
  async recuperar(email, redirigirA) {
    await llamar('POST', 'recover', { cuerpo: { email }, query: { redirect_to: redirigirA } });
  },
  async verificarHash(tokenHash, tipo) {
    const d = await llamar('POST', 'verify', { cuerpo: { token_hash: tokenHash, type: tipo } });
    return { tokenAcceso: d.access_token, usuario: d.user };
  },
  async obtenerUsuario(tokenAcceso) {
    return usuarioDe(await llamar('GET', 'user', { token: tokenAcceso }));
  },
  async cambiarPassword(tokenAcceso, password) {
    return usuarioDe(await llamar('PUT', 'user', { token: tokenAcceso, cuerpo: { password } }));
  },
  async invitar(email, redirigirA) {
    return usuarioDe(await llamar('POST', 'invite', { cuerpo: { email }, admin: true, query: { redirect_to: redirigirA } }));
  },
  async eliminarUsuario(id) {
    await llamar('DELETE', `admin/users/${encodeURIComponent(id)}`, { admin: true });
  },
};

module.exports = { auth, ErrorAuth };
