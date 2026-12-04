'use strict';
// Módulo 9: administración de cuentas por el equipo de soporte (RF-77 a RF-83).
const { db, ErrorBD } = require('../supabase/rest');
const { auth, ErrorAuth } = require('../supabase/auth');
const { config } = require('../config');
const v = require('../logic/validacion');
const { ErrorNegocio, usuariosPorIds } = require('./comun');
const { cerrarSesionesDe } = require('./sesiones');

const ROLES = ['estudiante', 'docente', 'administrador'];
const ESTADOS = ['pendiente', 'activo', 'inactivo'];

async function listar({ q, rol, estado }) {
  let consulta = db.from('usuarios').select('id_usuario,nombre,apellidos,email,rol,estado,foto,disciplina,fecha_registro').order('fecha_registro', { asc: false }).limit(200);
  const t = v.limpiar(q).replace(/[%*,()."]/g, ' ').trim();
  if (t) consulta = consulta.or(`nombre.ilike.*${t}*,apellidos.ilike.*${t}*,email.ilike.*${t}*`);
  if (ROLES.includes(rol)) consulta = consulta.eq('rol', rol);
  if (ESTADOS.includes(estado)) consulta = consulta.eq('estado', estado);
  return consulta;
}

// RF-77, RF-78, RF-79, RF-80, RF-83: cambia rol o estado sin borrar ningún registro histórico.
async function modificar(admin, idUsuario, { rol, estado, disciplina }) {
  const u = await db.from('usuarios').select('*').eq('id_usuario', idUsuario).maybeSingle();
  if (!u) throw new ErrorNegocio('La cuenta no existe.');
  if (!ROLES.includes(rol) || !ESTADOS.includes(estado)) throw new ErrorNegocio('Rol o estado inválido.');
  if (u.id_usuario === admin.id_usuario && (rol !== 'administrador' || estado !== 'activo')) {
    throw new ErrorNegocio('No puedes quitarte el rol de administrador ni desactivar tu propia cuenta.');
  }
  const cambios = {};
  if (rol !== u.rol) cambios.rol = rol;
  if (estado !== u.estado) cambios.estado = estado;
  const disc = v.limpiar(disciplina);
  if (rol === 'estudiante' && !u.disciplina) {
    if (!disc) throw new ErrorNegocio('Para asignar el rol de estudiante indica su disciplina académica.');
    cambios.disciplina = disc.slice(0, 120);
  }
  if (!Object.keys(cambios).length) return false;
  await db.update('usuarios', cambios).eq('id_usuario', u.id_usuario);
  if (cambios.estado === 'inactivo') await cerrarSesionesDe(u.id_usuario);
  const accion = cambios.estado === 'inactivo' ? 'desactivar' : cambios.estado === 'activo' && u.estado === 'inactivo' ? 'reactivar' : cambios.rol ? 'cambiar_rol' : 'modificar';
  await db.insert('bitacora_admin', {
    id_admin: admin.id_usuario, id_afectado: u.id_usuario, accion,
    detalle: { antes: { rol: u.rol, estado: u.estado }, despues: { rol, estado } },
  });
  return true;
}

// RF-78: el administrador registra una cuenta; Supabase envía un correo para que la persona defina su contraseña.
async function crearCuenta(admin, datos) {
  const errores = {};
  const nombre = v.validarTexto(datos.nombre, { nombre: 'el nombre', max: 80 });
  const apellidos = v.validarTexto(datos.apellidos, { nombre: 'los apellidos', max: 120 });
  const email = v.validarEmail(datos.email);
  const rol = ROLES.includes(datos.rol) ? datos.rol : null;
  const disciplina = v.validarTexto(datos.disciplina, { nombre: 'la disciplina', max: 120, requerido: rol === 'estudiante' });
  if (nombre.error) errores.nombre = nombre.error;
  if (apellidos.error) errores.apellidos = apellidos.error;
  if (email.error) errores.email = email.error;
  if (!rol) errores.rol = 'Elige un rol.';
  if (disciplina.error) errores.disciplina = disciplina.error;
  if (Object.keys(errores).length) return { errores };
  if (await db.from('usuarios').select('id_usuario').eq('email', email.valor).maybeSingle()) return { errores: { email: 'Ya existe una cuenta con este correo.' } };
  let ua;
  try {
    ua = await auth.invitar(email.valor, `${config.appUrl}/restablecer?tipo=invite`);
  } catch (e) {
    if (e instanceof ErrorAuth) return { errores: { email: 'No se pudo invitar a ese correo (puede que ya esté registrado).' } };
    throw e;
  }
  try {
    const [u] = await db.insert('usuarios', {
      auth_id: ua.id, nombre: nombre.valor, apellidos: apellidos.valor, email: email.valor, rol, disciplina: disciplina.valor, estado: 'pendiente',
    });
    await db.insert('bitacora_admin', { id_admin: admin.id_usuario, id_afectado: u.id_usuario, accion: 'crear_cuenta', detalle: { rol } });
    return { usuario: u };
  } catch (e) {
    await auth.eliminarUsuario(ua.id).catch(() => {});
    if (e instanceof ErrorBD && e.codigo === '23505') return { errores: { email: 'Ya existe una cuenta con este correo.' } };
    throw e;
  }
}

async function bitacora() {
  const filas = await db.from('bitacora_admin').select('*').order('fecha', { asc: false }).limit(200);
  const usuarios = await usuariosPorIds(filas.flatMap((f) => [f.id_admin, f.id_afectado]));
  return filas.map((f) => ({ ...f, admin: usuarios.get(f.id_admin), afectado: usuarios.get(f.id_afectado) }));
}

module.exports = { ROLES, ESTADOS, listar, modificar, crearCuenta, bitacora };
