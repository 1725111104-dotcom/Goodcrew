'use strict';
// Módulos 1 y 2: registro, inicio de sesión, recuperación y perfiles.
const crypto = require('node:crypto');
const { db, ErrorBD } = require('../supabase/rest');
const { auth, ErrorAuth } = require('../supabase/auth');
const { storage } = require('../supabase/storage');
const { config } = require('../config');
const v = require('../logic/validacion');
const { ErrorNegocio } = require('./comun');

const FOTO_PREDETERMINADA = 'perfil_predeterminado.png';
const COLOR_PRINCIPAL = '#5046E5';
const COLOR_SECUNDARIO = '#F97316';

const DISCIPLINAS = [
  'Administración', 'Arquitectura', 'Ciencias de la Comunicación', 'Ciencias del Deporte', 'Contaduría',
  'Derecho', 'Diseño Gráfico', 'Economía', 'Enfermería', 'Fisioterapia', 'Ingeniería Civil',
  'Ingeniería en Software', 'Ingeniería Industrial', 'Ingeniería Mecatrónica', 'Medicina', 'Mercadotecnia',
  'Nutrición', 'Psicología', 'Tecnologías de la Información',
];

function validarDatosPersonales(d, rol, errores) {
  const nombre = v.validarTexto(d.nombre, { nombre: 'tu nombre', max: 80 });
  const apellidos = v.validarTexto(d.apellidos, { nombre: 'tus apellidos', max: 120 });
  const disciplinaTexto = d.disciplina === '__otra' ? d.disciplina_otra : d.disciplina;
  const disciplina = v.validarTexto(disciplinaTexto, { nombre: 'tu disciplina académica', max: 120, requerido: rol === 'estudiante' });
  const telefono = v.validarTelefono(d.telefono);
  if (nombre.error) errores.nombre = nombre.error;
  if (apellidos.error) errores.apellidos = apellidos.error;
  if (disciplina.error) errores.disciplina = disciplina.error;
  if (telefono.error) errores.telefono = telefono.error;
  return { nombre: nombre.valor, apellidos: apellidos.valor, disciplina: disciplina.valor, telefono: telefono.valor };
}

// RF-01, RF-02, RF-03, RF-04, RF-09
async function registrar(datos, foto, siguiente = null) {
  const errores = {};
  const rol = datos.rol === 'docente' ? 'docente' : datos.rol === 'estudiante' ? 'estudiante' : null;
  if (!rol) errores.rol = 'Elige si te registras como estudiante o como docente.';
  const personales = validarDatosPersonales(datos, rol || 'estudiante', errores);
  const email = v.validarEmail(datos.email);
  if (email.error) errores.email = email.error;
  const password = v.validarPassword(datos.password);
  if (password.error) errores.password = password.error;
  let tipoFoto = null;
  if (foto) {
    const f = v.validarFoto(foto);
    if (f.error) errores.foto = f.error;
    else tipoFoto = f.valor;
  }
  if (Object.keys(errores).length) return { errores };

  const existente = await db.from('usuarios').select('id_usuario').eq('email', email.valor).maybeSingle();
  if (existente) return { errores: { email: 'Ya existe una cuenta con este correo. Inicia sesión o recupera tu contraseña.' } };

  let usuarioAuth;
  try {
    usuarioAuth = await auth.registrar(email.valor, password.valor, `${config.appUrl}/auth/confirmado${siguiente ? `?siguiente=${encodeURIComponent(siguiente)}` : ''}`);
  } catch (e) {
    if (e instanceof ErrorAuth) {
      if (/already|exists|registered/i.test(e.message + e.codigo)) return { errores: { email: 'Ya existe una cuenta con este correo.' } };
      if (/password/i.test(e.message)) return { errores: { password: 'La contraseña no cumple los requisitos de seguridad.' } };
      throw new ErrorNegocio('No se pudo crear la cuenta. Intenta de nuevo en unos minutos.');
    }
    throw e;
  }

  let usuario;
  try {
    [usuario] = await db.insert('usuarios', {
      auth_id: usuarioAuth.id,
      nombre: personales.nombre,
      apellidos: personales.apellidos,
      email: email.valor,
      telefono: personales.telefono,
      rol,
      disciplina: personales.disciplina,
      estado: 'pendiente',
    });
  } catch (e) {
    await auth.eliminarUsuario(usuarioAuth.id).catch(() => {});
    if (e instanceof ErrorBD && e.codigo === '23505') return { errores: { email: 'Ya existe una cuenta con este correo.' } };
    throw e;
  }

  if (foto && tipoFoto) {
    try { await guardarFoto(usuario, foto, tipoFoto); } catch { /* la foto es opcional: se conserva la predeterminada */ }
  }
  return { usuario };
}

// RF-05, RF-06, RF-07, RF-81
async function iniciarSesion(emailCrudo, password) {
  const email = v.validarEmail(emailCrudo);
  if (email.error || !password) throw new ErrorNegocio('Credenciales incorrectas, verifique sus datos');
  let sesionAuth;
  try {
    sesionAuth = await auth.iniciarSesion(email.valor, password);
  } catch (e) {
    if (e instanceof ErrorAuth) {
      if (/not.?confirmed/i.test(e.codigo + e.message)) {
        throw new ErrorNegocio('Tu correo aún no está verificado. Revisa el enlace que te enviamos.', 'sin_verificar');
      }
      throw new ErrorNegocio('Credenciales incorrectas, verifique sus datos');
    }
    throw e;
  }
  const usuario = await db.from('usuarios').select('*').eq('auth_id', sesionAuth.usuario.id).maybeSingle();
  if (!usuario || !['estudiante', 'docente', 'administrador'].includes(usuario.rol)) {
    throw new ErrorNegocio('Credenciales incorrectas, verifique sus datos');
  }
  if (usuario.estado === 'inactivo') throw new ErrorNegocio('Tu cuenta está inactiva. Contacta a soporte si crees que es un error.');
  if (usuario.estado === 'pendiente') {
    // El correo ya fue verificado (Supabase no emite sesión sin verificación): se habilita la cuenta (RF-04).
    const [act] = await db.update('usuarios', { estado: 'activo' }).eq('id_usuario', usuario.id_usuario);
    return act;
  }
  return usuario;
}

async function reenviarVerificacion(emailCrudo) {
  const email = v.validarEmail(emailCrudo);
  if (email.error) return;
  await auth.reenviarVerificacion(email.valor, `${config.appUrl}/auth/confirmado`).catch(() => {});
}

// RF-08: siempre responde igual, exista o no la cuenta, para no revelar correos registrados.
async function solicitarRecuperacion(emailCrudo) {
  const email = v.validarEmail(emailCrudo);
  if (email.error) throw new ErrorNegocio(email.error);
  await auth.recuperar(email.valor, `${config.appUrl}/restablecer`).catch(() => {});
}

async function restablecerPassword({ tokenAcceso, tokenHash, tipo }, password, confirmacion) {
  const p = v.validarPassword(password);
  if (p.error) throw new ErrorNegocio(p.error);
  if (password !== confirmacion) throw new ErrorNegocio('Las contraseñas no coinciden.');
  let token = tokenAcceso;
  try {
    if (!token && tokenHash) token = (await auth.verificarHash(tokenHash, tipo === 'invite' ? 'invite' : 'recovery')).tokenAcceso;
    if (!token) throw new ErrorNegocio('El enlace no es válido o ya expiró. Solicita uno nuevo.');
    await auth.cambiarPassword(token, p.valor);
  } catch (e) {
    if (e instanceof ErrorAuth) throw new ErrorNegocio('El enlace no es válido o ya expiró. Solicita uno nuevo.');
    throw e;
  }
}

// RF-14
async function guardarFoto(usuario, archivo, tipo) {
  const ruta = `${usuario.id_usuario}/${crypto.randomBytes(8).toString('hex')}.${tipo.ext}`;
  await storage.subir(ruta, archivo.datos, tipo.mime);
  await db.update('usuarios', { foto: ruta }).eq('id_usuario', usuario.id_usuario);
  if (usuario.foto && usuario.foto !== FOTO_PREDETERMINADA) await storage.eliminar(usuario.foto);
  return ruta;
}

async function cambiarFoto(usuario, archivo) {
  const f = v.validarFoto(archivo);
  if (f.error) throw new ErrorNegocio(f.error);
  return guardarFoto(usuario, archivo, f.valor);
}

async function eliminarFoto(usuario) {
  if (usuario.foto && usuario.foto !== FOTO_PREDETERMINADA) await storage.eliminar(usuario.foto);
  await db.update('usuarios', { foto: FOTO_PREDETERMINADA }).eq('id_usuario', usuario.id_usuario);
}

// RF-14, RF-90, RF-91, RF-92: el correo, el rol y el estado no se editan aquí.
async function actualizarPerfil(usuario, datos) {
  const errores = {};
  const personales = validarDatosPersonales(datos, usuario.rol, errores);
  const frase = v.validarFrase(datos.frase);
  if (frase.error) errores.frase = frase.error;
  const tema = datos.tema === 'oscuro' ? 'oscuro' : 'claro';
  let principal = COLOR_PRINCIPAL;
  let secundario = COLOR_SECUNDARIO;
  if (datos.restablecer_colores !== '1') {
    const c1 = v.validarColor(datos.color_principal);
    const c2 = v.validarColor(datos.color_secundario);
    if (c1.error) errores.color_principal = c1.error; else principal = c1.valor;
    if (c2.error) errores.color_secundario = c2.error; else secundario = c2.valor;
  }
  if (Object.keys(errores).length) return { errores };
  const [act] = await db.update('usuarios', {
    nombre: personales.nombre,
    apellidos: personales.apellidos,
    disciplina: personales.disciplina,
    telefono: personales.telefono,
    frase: frase.valor,
    tema,
    color_principal: principal,
    color_secundario: secundario,
  }).eq('id_usuario', usuario.id_usuario);
  return { usuario: act };
}

async function cambiarTema(usuario, tema) {
  await db.update('usuarios', { tema: tema === 'oscuro' ? 'oscuro' : 'claro' }).eq('id_usuario', usuario.id_usuario);
}

async function obtener(id) {
  if (!/^\d+$/.test(String(id))) return null;
  return db.from('usuarios').select('*').eq('id_usuario', id).maybeSingle();
}

module.exports = {
  FOTO_PREDETERMINADA, COLOR_PRINCIPAL, COLOR_SECUNDARIO, DISCIPLINAS,
  registrar, iniciarSesion, reenviarVerificacion, solicitarRecuperacion, restablecerPassword,
  cambiarFoto, eliminarFoto, actualizarPerfil, cambiarTema, obtener,
};
