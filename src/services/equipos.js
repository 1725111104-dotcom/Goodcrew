'use strict';
// Módulo 5: generación inteligente de equipos (RF-32 a RF-43).
const { db, ErrorBD } = require('../supabase/rest');
const { tamanosEquipos, validarEstricta, validarEdicion, generarRespaldo, resumenEquipo } = require('../logic/equipos');
const { calificacionBlanda } = require('../logic/calificaciones');
const { redondear2 } = require('../logic/escala');
const agente = require('../agente/openai');
const { ErrorNegocio, mapaPor, usuariosPorIds, nombreCompleto, nombreCorto } = require('./comun');
const proyectosSrv = require('./proyectos');
const habilidadesSrv = require('./habilidades');
const { notificar } = require('./notificaciones');

/*
 * RF-32 y RF-76: datos de cada participante con el catálogo del docente responsable.
 * Devuelve, por estudiante, los valores usados para equilibrar y la carga anónima para el agente.
 */
async function datosParticipantes(proyecto, ids) {
  const [duras, blandas, autos, accD, accB, cuest, cerrados] = await Promise.all([
    habilidadesSrv.delProyecto(proyecto.id_proyecto),
    habilidadesSrv.blandasDelProyecto(proyecto.id_proyecto),
    db.from('calificaciones_duras').select('id_evaluado,id_habilidad,valor').eq('id_proyecto', proyecto.id_proyecto).eq('tipo', 'autoevaluacion'),
    db.from('acumulados_duras').select('*').in('id_estudiante', ids),
    db.from('acumulados_blandas').select('*').in('id_estudiante', ids).eq('id_docente', proyecto.id_docente),
    db.from('resultados_iniciales').select('*').in('id_estudiante', ids),
    db.from('proyectos').select('id_proyecto').eq('id_docente', proyecto.id_docente).eq('estado', 'cerrado'),
  ]);
  const idsCerrados = cerrados.map((p) => p.id_proyecto);
  const [histD, histB] = idsCerrados.length
    ? await Promise.all([
      db.from('resultados_proyecto_duras').select('id_proyecto,id_estudiante,id_habilidad,calificacion').in('id_proyecto', idsCerrados).in('id_estudiante', ids),
      db.from('resultados_proyecto_blandas').select('id_proyecto,id_estudiante,id_blanda,promedio').in('id_proyecto', idsCerrados).in('id_estudiante', ids),
    ])
    : [[], []];
  const claveH = new Map(duras.map((h, i) => [h.id_habilidad, `H${i + 1}`]));
  const claveB = new Map(blandas.map((b, i) => [b.id_blanda, `B${i + 1}`]));
  const aliasProy = new Map(idsCerrados.map((id, i) => [id, `A${i + 1}`]));

  const estudiantes = ids.map((id, i) => {
    const alias = `E${String(i + 1).padStart(2, '0')}`;
    const misAutos = autos.filter((a) => a.id_evaluado === id);
    const actual = {};
    const acumulado = {};
    const blVal = {};
    const cuestVal = {};
    for (const h of duras) {
      const a = misAutos.find((x) => x.id_habilidad === h.id_habilidad);
      if (a) actual[h.id_habilidad] = a.valor;
      const ac = accD.find((x) => x.id_estudiante === id && x.id_habilidad === h.id_habilidad);
      if (ac) acumulado[h.id_habilidad] = Number(ac.valor);
    }
    for (const b of blandas) {
      const ac = accB.find((x) => x.id_estudiante === id && x.id_blanda === b.id_blanda);
      const c = cuest.find((x) => x.id_estudiante === id && x.id_blanda === b.id_blanda);
      if (c) cuestVal[b.id_blanda] = Number(c.valor);
      const vigente = ac ? Number(ac.valor) : calificacionBlanda(c ? Number(c.valor) : null, []).valor;
      if (vigente !== null) blVal[b.id_blanda] = vigente;
    }
    // Valor usado por habilidad dura: autoevaluación actual o, si falta, el acumulado con este docente (RF-40).
    const usadas = {};
    for (const h of duras) {
      const val = actual[h.id_habilidad] ?? acumulado[h.id_habilidad];
      if (val !== undefined) usadas[h.id_habilidad] = val;
    }
    const historial = idsCerrados
      .map((pid) => {
        const d = histD.filter((x) => x.id_proyecto === pid && x.id_estudiante === id && x.calificacion !== null);
        const b = histB.filter((x) => x.id_proyecto === pid && x.id_estudiante === id);
        if (!d.length && !b.length) return null;
        const durasH = {};
        const otras = [];
        for (const x of d) {
          if (claveH.has(x.id_habilidad)) durasH[claveH.get(x.id_habilidad)] = Number(x.calificacion);
          else otras.push(Number(x.calificacion));
        }
        return {
          actividad: aliasProy.get(pid),
          duras: durasH,
          promedio_otras_duras: otras.length ? redondear2(otras.reduce((s, v) => s + v, 0) / otras.length) : null,
          blandas: Object.fromEntries(b.filter((x) => claveB.has(x.id_blanda)).map((x) => [claveB.get(x.id_blanda), Number(x.promedio)])),
        };
      })
      .filter(Boolean);
    const sinAuto = duras.length > 0 && misAutos.length < duras.length;
    return {
      id, alias, sinAuto,
      sinDatos: sinAuto && Object.keys(acumulado).length === 0 && Object.keys(cuestVal).length === 0 && historial.length === 0,
      duras: usadas,
      blandas: blVal,
      carga: {
        alias,
        duras_actual: Object.fromEntries(Object.entries(actual).map(([h, val]) => [claveH.get(Number(h)), val])),
        duras_acumulado: Object.fromEntries(Object.entries(acumulado).map(([h, val]) => [claveH.get(Number(h)), val])),
        blandas: Object.fromEntries(Object.entries(blVal).map(([b, val]) => [claveB.get(Number(b)), val])),
        cuestionario: Object.fromEntries(Object.entries(cuestVal).map(([b, val]) => [claveB.get(Number(b)), val])),
        historial,
      },
    };
  });
  return {
    estudiantes, duras, blandas,
    habilidadesAgente: {
      duras: duras.map((h) => ({ clave: claveH.get(h.id_habilidad), nombre: h.nombre })),
      blandas: blandas.map((b) => ({ clave: claveB.get(b.id_blanda), nombre: b.nombre })),
    },
  };
}

// RF-41: dos intentos con el agente; si falla, algoritmo de respaldo. Toda propuesta se valida (RF-35, RF-36).
async function generar(docente, proyecto) {
  if (proyecto.estado !== 'activo') throw new ErrorNegocio('Los equipos solo se generan con la actividad Activa.');
  if (proyecto.equipos_confirmados) throw new ErrorNegocio('Los equipos ya fueron confirmados. Asigna a quienes se unieron después desde la actividad.');
  const parts = await db.from('participantes').select('id_estudiante').eq('id_proyecto', proyecto.id_proyecto).order('fecha_union');
  const ids = parts.map((p) => p.id_estudiante);
  if (ids.length < 2) throw new ErrorNegocio('Se necesitan al menos 2 participantes para generar equipos.');
  const tamanos = tamanosEquipos(ids.length, proyecto.tamano_equipo);
  const datos = await datosParticipantes(proyecto, ids);
  const porAlias = new Map(datos.estudiantes.map((e) => [e.alias, e.id]));

  let equipos = null;
  let justificaciones = [];
  let origen = 'agente';
  let intentos = 0;
  let falla = null;
  for (; intentos < 2 && !equipos; ) {
    intentos++;
    try {
      const resp = await agente.proponerEquipos({
        tamanos_equipos: tamanos,
        habilidades_duras_requeridas: datos.habilidadesAgente.duras,
        habilidades_blandas_requeridas: datos.habilidadesAgente.blandas,
        estudiantes: datos.estudiantes.map((e) => e.carga),
      });
      const propuesta = resp.map((e) => e.integrantes.map((a) => porAlias.get(a) ?? a));
      const val = validarEstricta(propuesta, ids, proyecto.tamano_equipo);
      if (!val.valida) throw new Error(`Propuesta inválida: ${val.errores.join(' ')}`);
      equipos = propuesta;
      justificaciones = resp.map((e) => e.justificacion);
    } catch (e) {
      falla = e.message;
      if (/llave/.test(e.message)) break; // sin llave no tiene caso reintentar
    }
  }
  if (!equipos) {
    origen = 'respaldo';
    equipos = generarRespaldo(datos.estudiantes.map((e) => ({ id: e.id, duras: e.duras, blandas: e.blandas })), proyecto.tamano_equipo);
    justificaciones = [];
    const val = validarEstricta(equipos, ids, proyecto.tamano_equipo);
    if (!val.valida) throw new ErrorNegocio(`No se pudo generar una propuesta válida: ${val.errores.join(' ')}`);
  }
  const propuesta = {
    equipos,
    justificaciones,
    sin_autoevaluacion: datos.estudiantes.filter((e) => e.sinAuto).map((e) => e.id),
    sin_datos: datos.estudiantes.filter((e) => e.sinDatos).map((e) => e.id),
    motivo_respaldo: origen === 'respaldo' ? falla : null,
  };
  await db.insert('generaciones_equipos', { id_proyecto: proyecto.id_proyecto, origen, intentos: Math.max(intentos, 1), valida: true, propuesta });
  return { origen, falla };
}

// Propuesta vigente con integrantes, promedios por habilidad y avisos (RF-37, RF-40).
async function propuestaActual(proyecto) {
  const g = await db.from('generaciones_equipos').select('*').eq('id_proyecto', proyecto.id_proyecto).order('fecha', { asc: false }).limit(1).maybeSingle();
  if (!g) return null;
  const parts = await db.from('participantes').select('id_estudiante').eq('id_proyecto', proyecto.id_proyecto);
  const ids = parts.map((p) => p.id_estudiante);
  const datos = await datosParticipantes(proyecto, ids);
  const porId = new Map(datos.estudiantes.map((e) => [e.id, e]));
  const usuarios = await usuariosPorIds(ids);
  const asignados = new Set(g.propuesta.equipos.flat());
  const equipos = g.propuesta.equipos.map((miembros, i) => {
    const integrantes = miembros.filter((id) => usuarios.has(id)).map((id) => ({ usuario: usuarios.get(id), datos: porId.get(id) }));
    const resumen = resumenEquipo(integrantes.map((x) => x.datos || {}), datos.duras.map((h) => ({ id: h.id_habilidad, nombre: h.nombre })));
    return { numero: i + 1, integrantes, resumen, justificacion: (g.propuesta.justificaciones || [])[i] || '' };
  });
  const sinEquipo = ids.filter((id) => !asignados.has(id)).map((id) => usuarios.get(id));
  const nombres = (lista) => (lista || []).map((id) => usuarios.get(id)).filter(Boolean);
  const validacion = validarEstricta(g.propuesta.equipos, ids, proyecto.tamano_equipo);
  return {
    generacion: g, equipos, sinEquipo, duras: datos.duras,
    sinAutoevaluacion: nombres(g.propuesta.sin_autoevaluacion),
    sinDatos: nombres(g.propuesta.sin_datos),
    validacion: g.origen === 'manual' ? validarEdicion(g.propuesta.equipos, ids) : validacion,
    estricta: validacion,
    // Participantes que se unieron después de generar la propuesta: hay que regenerar o asignarlos.
    nuevos: ids.filter((id) => !asignados.has(id)).length,
  };
}

// RF-38: edición del docente. asignacion: { idEstudiante: numeroEquipo | 'sin' }
async function editar(docente, proyecto, asignacion, numEquipos) {
  if (proyecto.estado !== 'activo' || proyecto.equipos_confirmados) throw new ErrorNegocio('Esta propuesta ya no se puede editar.');
  const parts = await db.from('participantes').select('id_estudiante').eq('id_proyecto', proyecto.id_proyecto);
  const ids = parts.map((p) => p.id_estudiante);
  const total = Math.max(1, Math.min(Number(numEquipos) || 1, ids.length));
  const equipos = Array.from({ length: total }, () => []);
  for (const id of ids) {
    const n = asignacion[id];
    if (n === undefined || n === 'sin' || n === '') continue;
    const k = Number(n);
    if (!Number.isInteger(k) || k < 1 || k > total) throw new ErrorNegocio('Equipo inválido en la edición.');
    equipos[k - 1].push(id);
  }
  const noVacios = equipos.filter((e) => e.length > 0);
  const val = validarEdicion(noVacios, ids);
  if (!val.valida) return { errores: val.errores };
  const anterior = await db.from('generaciones_equipos').select('propuesta').eq('id_proyecto', proyecto.id_proyecto).order('fecha', { asc: false }).limit(1).maybeSingle();
  await db.insert('generaciones_equipos', {
    id_proyecto: proyecto.id_proyecto, origen: 'manual', intentos: 1, valida: true,
    propuesta: { equipos: noVacios, justificaciones: [], sin_autoevaluacion: anterior?.propuesta?.sin_autoevaluacion || [], sin_datos: anterior?.propuesta?.sin_datos || [] },
  });
  return {};
}

async function avisarAsignacion(proyecto, idEquipo, idsNuevos, { tardio = false } = {}) {
  const equipo = await db.from('equipos').select('*').eq('id_equipo', idEquipo).single();
  const miembros = await db.from('integrantes_equipo').select('id_estudiante').eq('id_equipo', idEquipo);
  const usuarios = await usuariosPorIds(miembros.map((m) => m.id_estudiante));
  const lista = [];
  for (const m of miembros) {
    const u = usuarios.get(m.id_estudiante);
    const esNuevo = idsNuevos.includes(m.id_estudiante);
    const otros = miembros.filter((x) => x.id_estudiante !== m.id_estudiante).map((x) => nombreCorto(usuarios.get(x.id_estudiante)));
    if (esNuevo) {
      lista.push({
        id_usuario: u.id_usuario, id_proyecto: proyecto.id_proyecto, tipo: 'asignacion',
        titulo: `Equipo ${equipo.numero} · ${proyecto.nombre}`,
        mensaje: `Formas parte del Equipo ${equipo.numero} de ${proyecto.nombre} con ${otros.join(', ') || 'tu equipo'}.`,
      });
    } else if (tardio) {
      const nuevos = idsNuevos.map((id) => nombreCompleto(usuarios.get(id))).join(', ');
      lista.push({
        id_usuario: u.id_usuario, id_proyecto: proyecto.id_proyecto, tipo: 'asignacion',
        titulo: `Nuevo integrante en el Equipo ${equipo.numero}`,
        mensaje: `${nuevos} se unió a tu equipo en ${proyecto.nombre}.`,
      });
    }
  }
  await notificar(lista);
}

// RF-39 y RF-84
async function confirmar(docente, proyecto) {
  const actual = await propuestaActual(proyecto);
  if (!actual) throw new ErrorNegocio('Primero genera una propuesta de equipos.');
  if (!actual.validacion.valida) throw new ErrorNegocio(actual.validacion.errores.join(' '));
  try {
    await db.rpc('gc_confirmar_equipos', { p_proyecto: proyecto.id_proyecto, p_origen: actual.generacion.origen, p_equipos: actual.generacion.propuesta.equipos });
  } catch (e) {
    if (e instanceof ErrorBD) throw new ErrorNegocio(e.codigo === '23505' ? 'Un estudiante quedó en dos equipos. Revisa la propuesta.' : e.message);
    throw e;
  }
  const equipos = await db.from('equipos').select('id_equipo').eq('id_proyecto', proyecto.id_proyecto);
  for (const e of equipos) {
    const miembros = await db.from('integrantes_equipo').select('id_estudiante').eq('id_equipo', e.id_equipo);
    await avisarAsignacion(proyecto, e.id_equipo, miembros.map((m) => m.id_estudiante));
  }
}

// RF-43: asignación de quienes se unieron después de confirmar.
async function asignarTardios(docente, proyecto, idsCrudos, destino) {
  if (proyecto.estado !== 'activo') throw new ErrorNegocio('Los equipos no se pueden modificar después de finalizar la actividad.');
  if (!proyecto.equipos_confirmados) throw new ErrorNegocio('Primero confirma los equipos de la actividad.');
  const ids = [...new Set([].concat(idsCrudos || []).map(Number).filter(Boolean))];
  if (!ids.length) throw new ErrorNegocio('Selecciona al menos un estudiante sin equipo.');
  const parts = await proyectosSrv.participantes(proyecto.id_proyecto);
  const sinEquipo = new Set(parts.filter((p) => !p.equipo).map((p) => p.id_estudiante));
  if (ids.some((id) => !sinEquipo.has(id))) throw new ErrorNegocio('Solo puedes asignar a participantes que aún no tienen equipo.');
  const idEquipo = destino === 'nuevo' ? null : Number(destino);
  try {
    const r = await db.rpc('gc_asignar_tardios', { p_proyecto: proyecto.id_proyecto, p_estudiantes: ids, p_equipo: idEquipo });
    await avisarAsignacion(proyecto, r.id_equipo, ids, { tardio: true });
  } catch (e) {
    if (e instanceof ErrorBD) throw new ErrorNegocio(e.codigo === '23505' ? 'Ese estudiante ya tiene equipo.' : e.message);
    throw e;
  }
}

module.exports = { datosParticipantes, generar, propuestaActual, editar, confirmar, asignarTardios, mapaPor };
