'use strict';
// Módulo 4: actividades (proyectos), periodos de evaluación, código de acceso, invitaciones y bloqueos.
const crypto = require('node:crypto');
const { db, ErrorBD } = require('../supabase/rest');
const { config } = require('../config');
const v = require('../logic/validacion');
const { ErrorNegocio, mapaPor, usuariosPorIds, nombreCompleto, nombreDocente, unicos } = require('./comun');
const { notificar } = require('./notificaciones');

const TIPOS_PERIODO = [
  { tipo: 'autoevaluacion_dura', etiqueta: 'Autoevaluación (duras)' },
  { tipo: 'coevaluacion_dura', etiqueta: 'Coevaluación (duras)' },
  { tipo: 'docente_dura', etiqueta: 'Evaluación docente' },
  { tipo: 'coevaluacion_blanda', etiqueta: 'Coevaluación (blandas)' },
];
const ETIQUETA_PERIODO = Object.fromEntries(TIPOS_PERIODO.map((t) => [t.tipo, t.etiqueta]));
const ETIQUETA_ESTADO = { activo: 'Activa', finalizado: 'Finalizada', cerrado: 'Cerrada' };

// Estado de un periodo según la fecha y el estado de la actividad (RF-28, RF-29).
function estadoPeriodo(periodo, proyecto, ahora = new Date()) {
  if (!periodo) return 'sin_periodo';
  const ini = new Date(periodo.fecha_inicio);
  const fin = new Date(periodo.fecha_fin);
  if (proyecto.estado === 'cerrado') return 'cerrado';
  if (periodo.tipo === 'autoevaluacion_dura') {
    if (proyecto.estado !== 'activo') return 'cerrado';
  } else if (proyecto.estado === 'activo') {
    return 'al_finalizar';
  }
  if (ahora < ini) return 'programado';
  if (ahora > fin) return 'vencido';
  return 'abierto';
}

const ETIQUETA_ESTADO_PERIODO = { abierto: 'Abierto', programado: 'Programado', vencido: 'Cerrado', cerrado: 'Cerrado', al_finalizar: 'Al finalizar', sin_periodo: '—' };

function validarDatos(datos) {
  const errores = {};
  const nombre = v.validarTexto(datos.nombre, { nombre: 'el nombre de la actividad', max: 120 });
  const descripcion = v.validarTexto(datos.descripcion, { nombre: 'el objetivo', max: 2000 });
  if (nombre.error) errores.nombre = nombre.error;
  if (descripcion.error) errores.descripcion = descripcion.error;
  const tamano = Number(datos.tamano);
  if (!Number.isInteger(tamano) || tamano < 2 || tamano > 50) errores.tamano = 'Escribe un número entero mayor o igual a 2.';
  const blandas = unicos([].concat(datos.blandas || []).map(Number)).filter((x) => x >= 1 && x <= 32767);
  const duras = unicos([].concat(datos.duras || []).map(Number)).filter((x) => Number.isInteger(x) && x > 0);
  if (!blandas.length && !duras.length) errores.habilidades = 'Selecciona al menos una habilidad para evaluar.';
  const periodos = [];
  for (const t of TIPOS_PERIODO) {
    const ini = v.fechaLocalAIso(datos[`${t.tipo}_inicio`]);
    const fin = v.fechaLocalAIso(datos[`${t.tipo}_fin`], true);
    if (!ini || !fin) errores[t.tipo] = `Indica inicio y fin de ${t.etiqueta.toLowerCase()}.`;
    else if (new Date(fin) <= new Date(ini)) errores[t.tipo] = `El fin de ${t.etiqueta.toLowerCase()} debe ser posterior a su inicio.`;
    periodos.push({ tipo: t.tipo, inicio: ini, fin });
  }
  const auto = periodos[0];
  if (auto.fin && periodos.slice(1).some((p) => p.inicio && new Date(p.inicio) < new Date(auto.fin))) {
    errores.periodos = 'Las coevaluaciones y la evaluación docente deben iniciar después de que termine la autoevaluación (RF-28).';
  }
  return { errores, valores: { nombre: nombre.valor, descripcion: descripcion.valor, tamano, blandas, duras, periodos } };
}

// RF-23 a RF-28
async function crear(docente, datos) {
  const { errores, valores } = validarDatos(datos);
  if (Object.keys(errores).length) return { errores, valores };
  for (let intento = 0; intento < 5; intento++) {
    try {
      const r = await db.rpc('gc_crear_proyecto', {
        p_docente: docente.id_usuario,
        p_datos: { ...valores, codigo: v.generarCodigoAcceso() },
      });
      return { id: r.id_proyecto };
    } catch (e) {
      if (e instanceof ErrorBD && e.codigo === '23505' && /codigo/.test(e.message + e.detalle)) continue;
      if (e instanceof ErrorBD && e.codigo === 'P0001') return { errores: { habilidades: e.message }, valores };
      throw e;
    }
  }
  throw new ErrorNegocio('No se pudo generar un código de acceso. Intenta de nuevo.');
}

async function obtener(id) {
  if (!/^\d+$/.test(String(id))) return null;
  const p = await db.from('proyectos').select('*').eq('id_proyecto', id).maybeSingle();
  if (!p) return null;
  const periodos = await db.from('periodos_evaluacion').select('*').eq('id_proyecto', id);
  p.periodos = TIPOS_PERIODO.map((t) => periodos.find((x) => x.tipo === t.tipo)).filter(Boolean);
  p.periodo = Object.fromEntries(p.periodos.map((x) => [x.tipo, x]));
  p.fechaFinal = p.periodos.reduce((m, x) => (!m || new Date(x.fecha_fin) > new Date(m) ? x.fecha_fin : m), null);
  return p;
}

async function delDocente(idProyecto, docente) {
  const p = await obtener(idProyecto);
  if (!p || p.id_docente !== docente.id_usuario) throw new ErrorNegocio('No encontramos esa actividad entre las tuyas.', 'no_encontrado');
  return p;
}

async function participacion(idProyecto, idEstudiante) {
  return db.from('participantes').select('*').eq('id_proyecto', idProyecto).eq('id_estudiante', idEstudiante).maybeSingle();
}

async function delEstudiante(idProyecto, estudiante) {
  const p = await obtener(idProyecto);
  if (!p || !(await participacion(p.id_proyecto, estudiante.id_usuario))) throw new ErrorNegocio('No participas en esa actividad.', 'no_encontrado');
  return p;
}

async function conPeriodos(proyectos) {
  if (!proyectos.length) return [];
  const periodos = await db.from('periodos_evaluacion').select('*').in('id_proyecto', proyectos.map((p) => p.id_proyecto));
  return proyectos.map((p) => {
    const ps = periodos.filter((x) => x.id_proyecto === p.id_proyecto);
    return {
      ...p,
      periodos: TIPOS_PERIODO.map((t) => ps.find((x) => x.tipo === t.tipo)).filter(Boolean),
      periodo: Object.fromEntries(ps.map((x) => [x.tipo, x])),
      fechaFinal: ps.reduce((m, x) => (!m || new Date(x.fecha_fin) > new Date(m) ? x.fecha_fin : m), null),
    };
  });
}

async function listarDocente(idDocente, { estados } = {}) {
  let q = db.from('proyectos').select('*').eq('id_docente', idDocente).order('fecha_creacion', { asc: false });
  if (estados) q = q.in('estado', estados);
  return conPeriodos(await q);
}

async function listarEstudiante(idEstudiante, { estados } = {}) {
  const parts = await db.from('participantes').select('id_proyecto').eq('id_estudiante', idEstudiante);
  if (!parts.length) return [];
  let q = db.from('proyectos').select('*').in('id_proyecto', parts.map((x) => x.id_proyecto)).order('fecha_creacion', { asc: false });
  if (estados) q = q.in('estado', estados);
  const lista = await conPeriodos(await q);
  const docentes = await usuariosPorIds(lista.map((p) => p.id_docente));
  return lista.map((p) => ({ ...p, docente: docentes.get(p.id_docente) }));
}

// Participantes con su equipo y la fecha en que se unieron.
async function participantes(idProyecto) {
  const parts = await db.from('participantes').select('*').eq('id_proyecto', idProyecto).order('fecha_union');
  const [usuarios, integrantes, equipos] = await Promise.all([
    usuariosPorIds(parts.map((p) => p.id_estudiante)),
    db.from('integrantes_equipo').select('*').eq('id_proyecto', idProyecto),
    db.from('equipos').select('*').eq('id_proyecto', idProyecto).order('numero'),
  ]);
  const eqDe = mapaPor(integrantes, 'id_estudiante');
  const eqPorId = mapaPor(equipos, 'id_equipo');
  return parts.map((p) => {
    const i = eqDe.get(p.id_estudiante);
    return { ...p, usuario: usuarios.get(p.id_estudiante), equipo: i ? eqPorId.get(i.id_equipo) : null };
  });
}

async function equiposConIntegrantes(idProyecto) {
  const [equipos, integrantes] = await Promise.all([
    db.from('equipos').select('*').eq('id_proyecto', idProyecto).order('numero'),
    db.from('integrantes_equipo').select('*').eq('id_proyecto', idProyecto),
  ]);
  const usuarios = await usuariosPorIds(integrantes.map((i) => i.id_estudiante));
  return equipos.map((e) => ({
    ...e,
    integrantes: integrantes.filter((i) => i.id_equipo === e.id_equipo).map((i) => usuarios.get(i.id_estudiante)).filter(Boolean)
      .sort((a, b) => nombreCompleto(a).localeCompare(nombreCompleto(b), 'es')),
  }));
}

async function equipoDe(idProyecto, idEstudiante) {
  const i = await db.from('integrantes_equipo').select('*').eq('id_proyecto', idProyecto).eq('id_estudiante', idEstudiante).maybeSingle();
  if (!i) return null;
  const [equipo, otros] = await Promise.all([
    db.from('equipos').select('*').eq('id_equipo', i.id_equipo).single(),
    db.from('integrantes_equipo').select('id_estudiante').eq('id_equipo', i.id_equipo),
  ]);
  const usuarios = await usuariosPorIds(otros.map((o) => o.id_estudiante));
  return { ...equipo, integrantes: otros.map((o) => usuarios.get(o.id_estudiante)).filter(Boolean) };
}

async function estaBloqueado(idDocente, idEstudiante) {
  return Boolean(await db.from('bloqueos_docente').select('id_docente').eq('id_docente', idDocente).eq('id_estudiante', idEstudiante).maybeSingle());
}

async function vistaPreviaCodigo(codigoCrudo) {
  const codigo = v.normalizarCodigo(codigoCrudo);
  if (!/^[A-Z0-9]{8}$/.test(codigo)) return null;
  const p = await db.from('proyectos').select('id_proyecto,nombre,estado,id_docente').eq('codigo_acceso', codigo).maybeSingle();
  if (!p) return null;
  const d = await db.from('usuarios').select('nombre,apellidos').eq('id_usuario', p.id_docente).maybeSingle();
  return { nombre: p.nombre, docente: nombreDocente(d), estado: ETIQUETA_ESTADO[p.estado], activo: p.estado === 'activo' };
}

async function agregarParticipante(proyecto, estudiante) {
  if (estudiante.rol !== 'estudiante') throw new ErrorNegocio('Solo los estudiantes pueden unirse a una actividad.');
  if (proyecto.estado !== 'activo') throw new ErrorNegocio('La actividad ya no acepta participantes: solo se puede unir mientras está Activa.');
  if (await estaBloqueado(proyecto.id_docente, estudiante.id_usuario)) throw new ErrorNegocio('No puedes unirte a las actividades de este docente.');
  if (await participacion(proyecto.id_proyecto, estudiante.id_usuario)) throw new ErrorNegocio('Ya participas en esta actividad.');
  await db.insert('participantes', { id_proyecto: proyecto.id_proyecto, id_estudiante: estudiante.id_usuario });
  const tarde = proyecto.equipos_confirmados;
  await notificar({
    id_usuario: proyecto.id_docente,
    id_proyecto: proyecto.id_proyecto,
    tipo: tarde ? 'participante_sin_equipo' : 'nuevo_participante',
    titulo: tarde ? 'Nuevo participante sin equipo' : 'Nuevo participante',
    mensaje: `${nombreCompleto(estudiante)} se unió a ${proyecto.nombre}.${tarde ? ' Asígnalo a un equipo.' : ''}`,
  });
}

// RF-24: unirse con código.
async function unirsePorCodigo(estudiante, codigoCrudo) {
  const codigo = v.normalizarCodigo(codigoCrudo);
  if (!/^[A-Z0-9]{8}$/.test(codigo)) throw new ErrorNegocio('El código tiene 8 caracteres (letras y números).');
  const p = await db.from('proyectos').select('*').eq('codigo_acceso', codigo).maybeSingle();
  if (!p) throw new ErrorNegocio('No encontramos una actividad con ese código.');
  await agregarParticipante(p, estudiante);
  return p;
}

// RF-24: invitaciones por correo. Mientras no haya envío de correo, se notifica dentro de la
// plataforma a quien ya tenga cuenta y el docente recibe los enlaces para compartirlos.
async function invitar(docente, proyecto, textoCorreos) {
  if (proyecto.estado !== 'activo') throw new ErrorNegocio('Solo se puede invitar mientras la actividad está Activa.');
  const correos = unicos(String(textoCorreos || '').split(/[\s,;]+/).map((c) => c.trim().toLowerCase()).filter(Boolean));
  if (!correos.length) throw new ErrorNegocio('Escribe al menos un correo.');
  if (correos.length > 100) throw new ErrorNegocio('Invita a 100 correos como máximo a la vez.');
  const invalidos = correos.filter((c) => v.validarEmail(c).error);
  if (invalidos.length) throw new ErrorNegocio(`Revisa estos correos: ${invalidos.join(', ')}`);
  const expira = new Date(Date.now() + config.diasInvitacion * 86400000).toISOString();
  const enlaces = [];
  for (const email of correos) {
    const token = crypto.randomBytes(24).toString('base64url');
    await db.insert('invitaciones', { id_proyecto: proyecto.id_proyecto, email, token_hash: v.sha256(token), fecha_expiracion: expira });
    const enlace = `${config.appUrl}/invitacion/${token}`;
    enlaces.push({ email, enlace });
    const u = await db.from('usuarios').select('id_usuario,rol').eq('email', email).maybeSingle();
    if (u && u.rol === 'estudiante') {
      await notificar({
        id_usuario: u.id_usuario, id_proyecto: proyecto.id_proyecto, tipo: 'invitacion',
        titulo: `Invitación a ${proyecto.nombre}`,
        mensaje: `${nombreDocente(docente)} te invitó a unirte. Abre la invitación: ${enlace}`,
      });
    }
  }
  return enlaces;
}

async function buscarInvitacion(token) {
  if (!token || token.length > 100) return null;
  const inv = await db.from('invitaciones').select('*').eq('token_hash', v.sha256(token)).maybeSingle();
  if (!inv) return null;
  if (inv.estado === 'enviada' && new Date(inv.fecha_expiracion) < new Date()) {
    await db.update('invitaciones', { estado: 'expirada' }).eq('id_invitacion', inv.id_invitacion);
    inv.estado = 'expirada';
  }
  const proyecto = await obtener(inv.id_proyecto);
  const docente = proyecto ? await db.from('usuarios').select('nombre,apellidos').eq('id_usuario', proyecto.id_docente).maybeSingle() : null;
  return { ...inv, proyecto, docente };
}

async function aceptarInvitacion(estudiante, token) {
  const inv = await buscarInvitacion(token);
  if (!inv || !inv.proyecto) throw new ErrorNegocio('La invitación no existe.');
  if (inv.estado === 'expirada') throw new ErrorNegocio('La invitación expiró. Pide a tu docente una nueva o usa el código de acceso.');
  if (inv.estado === 'aceptada') throw new ErrorNegocio('Esta invitación ya fue usada.');
  if (inv.email !== estudiante.email) throw new ErrorNegocio(`Esta invitación es para ${inv.email}. Inicia sesión con esa cuenta.`);
  await agregarParticipante(inv.proyecto, estudiante);
  await db.update('invitaciones', { estado: 'aceptada' }).eq('id_invitacion', inv.id_invitacion);
  return inv.proyecto;
}

// RF-29: Activo → Finalizado. El cierre (Finalizado → Cerrado) lo hace resultados.cerrarProyecto.
async function finalizar(docente, proyecto) {
  if (proyecto.estado !== 'activo') throw new ErrorNegocio('Solo se puede finalizar una actividad Activa.');
  if (!proyecto.equipos_confirmados) throw new ErrorNegocio('Confirma los equipos antes de finalizar la actividad.');
  const sinEquipo = (await participantes(proyecto.id_proyecto)).filter((p) => !p.equipo);
  if (sinEquipo.length) throw new ErrorNegocio(`Asigna a un equipo a ${sinEquipo.map((p) => nombreCompleto(p.usuario)).join(', ')} antes de finalizar: después ya no se pueden modificar los equipos.`);
  await db.update('proyectos', { estado: 'finalizado' }).eq('id_proyecto', proyecto.id_proyecto).eq('id_docente', docente.id_usuario);
}

// RF-30: ampliar la fecha límite o reabrir temporalmente un periodo.
async function ampliarPeriodo(docente, proyecto, idPeriodo, nuevaFinTexto, abrirAhora) {
  if (proyecto.estado === 'cerrado') throw new ErrorNegocio('La actividad está cerrada: ya no se aceptan evaluaciones.');
  const p = proyecto.periodos.find((x) => String(x.id_periodo) === String(idPeriodo));
  if (!p) throw new ErrorNegocio('Periodo no encontrado.');
  if (p.tipo === 'autoevaluacion_dura' && proyecto.estado !== 'activo') throw new ErrorNegocio('La autoevaluación solo se puede ampliar mientras la actividad está Activa.');
  const fin = v.fechaLocalAIso(nuevaFinTexto, true);
  if (!fin) throw new ErrorNegocio('Indica la nueva fecha de finalización.');
  const ahora = new Date();
  if (new Date(fin) <= ahora) throw new ErrorNegocio('La nueva fecha de finalización debe ser futura.');
  const cambios = { fecha_fin: fin };
  if (new Date(p.fecha_fin) < ahora) cambios.reabierto = true;
  if (abrirAhora && new Date(p.fecha_inicio) > ahora) cambios.fecha_inicio = ahora.toISOString();
  if (new Date(cambios.fecha_inicio || p.fecha_inicio) >= new Date(fin)) throw new ErrorNegocio('La fecha de fin debe ser posterior al inicio del periodo.');
  await db.update('periodos_evaluacion', cambios).eq('id_periodo', p.id_periodo);
}

// RF-79, RF-80: el docente bloquea o reactiva a un estudiante solo para sus actividades futuras.
async function cambiarBloqueo(docente, idEstudiante, bloquear) {
  const proyectos = await db.from('proyectos').select('id_proyecto').eq('id_docente', docente.id_usuario);
  const ids = proyectos.map((p) => p.id_proyecto);
  const participa = ids.length ? await db.from('participantes').select('id_estudiante').eq('id_estudiante', idEstudiante).in('id_proyecto', ids).limit(1) : [];
  if (!participa.length) throw new ErrorNegocio('Solo puedes desactivar a estudiantes que participan en tus actividades.');
  if (bloquear) {
    await db.insert('bloqueos_docente', { id_docente: docente.id_usuario, id_estudiante: idEstudiante }, { upsert: true, onConflict: 'id_docente,id_estudiante', ignorarDuplicados: true });
  } else {
    await db.delete('bloqueos_docente').eq('id_docente', docente.id_usuario).eq('id_estudiante', idEstudiante);
  }
}

async function bloqueadosPor(idDocente) {
  const filas = await db.from('bloqueos_docente').select('id_estudiante').eq('id_docente', idDocente);
  return new Set(filas.map((f) => f.id_estudiante));
}

module.exports = {
  TIPOS_PERIODO, ETIQUETA_PERIODO, ETIQUETA_ESTADO, ETIQUETA_ESTADO_PERIODO, estadoPeriodo,
  crear, obtener, delDocente, delEstudiante, participacion, listarDocente, listarEstudiante, participantes,
  equiposConIntegrantes, equipoDe, estaBloqueado, vistaPreviaCodigo, unirsePorCodigo, invitar,
  buscarInvitacion, aceptarInvitacion, finalizar, ampliarPeriodo, cambiarBloqueo, bloqueadosPor, validarDatos,
};
