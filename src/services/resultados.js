'use strict';
// Módulo 8: cierre y cálculo de resultados, acumulados, estadísticas del perfil e historial.
const { db } = require('../supabase/rest');
const { calificacionDura, calificacionBlanda, acumuladoDura, promedio } = require('../logic/calificaciones');
const { redondear2, etiquetaPromedio } = require('../logic/escala');
const { ErrorNegocio, mapaPor, agruparPor, unicos, usuariosPorIds, nombreCompleto } = require('./comun');
const proyectosSrv = require('./proyectos');
const habilidadesSrv = require('./habilidades');
const { notificar } = require('./notificaciones');

const normalizar = (s) => String(s || '').trim().toLowerCase();

/*
 * Calcula (sin guardar) los resultados de una actividad: por integrante y habilidad dura
 * (RF-52 a RF-56) y por integrante y habilidad blanda (RF-67, RF-71).
 */
async function calcularFilas(proyecto, { cierreExcepcional = proyecto.cierre_excepcional } = {}) {
  const [equipos, duras, blandas, cd, cb] = await Promise.all([
    proyectosSrv.equiposConIntegrantes(proyecto.id_proyecto),
    habilidadesSrv.delProyecto(proyecto.id_proyecto),
    habilidadesSrv.blandasDelProyecto(proyecto.id_proyecto),
    db.from('calificaciones_duras').select('id_evaluado,id_habilidad,tipo,valor').eq('id_proyecto', proyecto.id_proyecto),
    db.from('calificaciones_blandas').select('id_evaluado,id_blanda,valor').eq('id_proyecto', proyecto.id_proyecto),
  ]);
  const filasDuras = [];
  const filasBlandas = [];
  for (const eq of equipos) {
    for (const u of eq.integrantes) {
      const mias = cd.filter((c) => c.id_evaluado === u.id_usuario);
      for (const h of duras) {
        const deH = mias.filter((c) => c.id_habilidad === h.id_habilidad);
        const auto = deH.find((c) => c.tipo === 'autoevaluacion');
        const coVals = deH.filter((c) => c.tipo === 'coevaluacion').map((c) => c.valor);
        const doc = deH.find((c) => c.tipo === 'docente');
        const co = promedio(coVals);
        const r = calificacionDura({ auto: auto ? auto.valor : null, co, docente: doc ? doc.valor : null }, { cierreExcepcional });
        filasDuras.push({
          equipo: eq, usuario: u, habilidad: h, numCo: coVals.length, coValores: coVals,
          autoevaluacion: auto ? auto.valor : null,
          prom_coevaluacion: co === null ? null : redondear2(co),
          eval_docente: doc ? doc.valor : null,
          calificacion: r.calificacion, estado: r.estado,
        });
      }
      const misB = cb.filter((c) => c.id_evaluado === u.id_usuario);
      for (const b of blandas) {
        const vals = misB.filter((c) => c.id_blanda === b.id_blanda).map((c) => c.valor);
        const prom = promedio(vals);
        filasBlandas.push({ equipo: eq, usuario: u, blanda: b, num: vals.length, valores: vals, promedio: prom === null ? null : redondear2(prom) });
      }
    }
  }
  return { equipos, duras, blandas, filasDuras, filasBlandas };
}

// RF-75: nivel acumulado de cada habilidad dura con los proyectos cerrados donde fue evaluada.
async function actualizarAcumuladoDura(idEstudiante, idHabilidad) {
  const filas = await db.from('resultados_proyecto_duras').select('id_proyecto,calificacion,estado').eq('id_estudiante', idEstudiante).eq('id_habilidad', idHabilidad);
  const acc = acumuladoDura(filas);
  if (acc.valor === null) {
    await db.delete('acumulados_duras').eq('id_estudiante', idEstudiante).eq('id_habilidad', idHabilidad);
    return;
  }
  await db.insert('acumulados_duras', { id_estudiante: idEstudiante, id_habilidad: idHabilidad, valor: acc.valor, estado: acc.estado, fecha_actualizacion: new Date().toISOString() }, { upsert: true, onConflict: 'id_estudiante,id_habilidad' });
}

// RF-68 a RF-71: acumulado de blandas dentro del catálogo del docente.
async function actualizarAcumuladoBlanda(idEstudiante, idDocente, idBlanda) {
  const proys = await db.from('proyectos').select('id_proyecto').eq('id_docente', idDocente).eq('estado', 'cerrado');
  const ids = proys.map((p) => p.id_proyecto);
  const [prom, cuest] = await Promise.all([
    ids.length ? db.from('resultados_proyecto_blandas').select('promedio').eq('id_estudiante', idEstudiante).eq('id_blanda', idBlanda).in('id_proyecto', ids) : [],
    db.from('resultados_iniciales').select('valor').eq('id_estudiante', idEstudiante).eq('id_blanda', idBlanda).maybeSingle(),
  ]);
  const r = calificacionBlanda(cuest ? Number(cuest.valor) : null, prom.map((p) => Number(p.promedio)));
  if (r.valor === null) return;
  await db.insert('acumulados_blandas', { id_estudiante: idEstudiante, id_docente: idDocente, id_blanda: idBlanda, valor: r.valor, estado: r.estado, fecha_actualizacion: new Date().toISOString() }, { upsert: true, onConflict: 'id_estudiante,id_docente,id_blanda' });
}

// Guarda los resultados de una actividad Cerrada, actualiza acumulados y avisa a los estudiantes (RF-88).
async function guardarResultados(proyecto) {
  const { filasDuras, filasBlandas, duras, blandas } = await calcularFilas(proyecto);
  const ahora = new Date().toISOString();
  if (filasDuras.length) {
    await db.insert('resultados_proyecto_duras', filasDuras.map((f) => ({
      id_proyecto: proyecto.id_proyecto, id_estudiante: f.usuario.id_usuario, id_habilidad: f.habilidad.id_habilidad,
      autoevaluacion: f.autoevaluacion, prom_coevaluacion: f.prom_coevaluacion, eval_docente: f.eval_docente,
      calificacion: f.calificacion, estado: f.estado, fecha_calculo: ahora,
    })), { upsert: true, onConflict: 'id_proyecto,id_estudiante,id_habilidad' });
  }
  const conPromedio = filasBlandas.filter((f) => f.promedio !== null);
  if (conPromedio.length) {
    await db.insert('resultados_proyecto_blandas', conPromedio.map((f) => ({
      id_proyecto: proyecto.id_proyecto, id_estudiante: f.usuario.id_usuario, id_blanda: f.blanda.id_blanda, promedio: f.promedio, fecha_calculo: ahora,
    })), { upsert: true, onConflict: 'id_proyecto,id_estudiante,id_blanda' });
  }
  const estudiantes = unicos(filasDuras.map((f) => f.usuario.id_usuario).concat(filasBlandas.map((f) => f.usuario.id_usuario)));
  for (const id of estudiantes) {
    for (const h of duras) await actualizarAcumuladoDura(id, h.id_habilidad);
    for (const b of blandas) await actualizarAcumuladoBlanda(id, proyecto.id_docente, b.id_blanda);
  }
  await notificar(estudiantes.map((id) => ({
    id_usuario: id, id_proyecto: proyecto.id_proyecto, tipo: 'resultados',
    titulo: 'Resultados calculados',
    mensaje: `${proyecto.nombre} se cerró y tus resultados ya están disponibles.`,
  })));
}

// RF-29 (Cerrado) y RF-31 (cierre excepcional).
async function cerrarProyecto(docente, proyecto, { excepcional = false } = {}) {
  if (proyecto.id_docente !== docente.id_usuario) throw new ErrorNegocio('No encontramos esa actividad entre las tuyas.');
  if (excepcional) {
    if (!['finalizado', 'cerrado'].includes(proyecto.estado)) throw new ErrorNegocio('El cierre excepcional se autoriza cuando la actividad está Finalizada.');
    if (proyecto.cierre_excepcional) throw new ErrorNegocio('El cierre excepcional ya estaba autorizado.');
  } else if (proyecto.estado !== 'finalizado') {
    throw new ErrorNegocio('Solo se puede cerrar una actividad Finalizada.');
  }
  const cambios = { estado: 'cerrado' };
  if (excepcional) Object.assign(cambios, { cierre_excepcional: true, fecha_cierre_excepcional: new Date().toISOString() });
  const [act] = await db.update('proyectos', cambios).eq('id_proyecto', proyecto.id_proyecto);
  await guardarResultados({ ...proyecto, ...act });
}

// ---------- Consultas para perfil, detalles e historial ----------
async function proyectosCerradosDe(idEstudiante, idDocente) {
  const parts = await db.from('participantes').select('id_proyecto').eq('id_estudiante', idEstudiante);
  if (!parts.length) return [];
  let q = db.from('proyectos').select('*').in('id_proyecto', parts.map((p) => p.id_proyecto)).eq('estado', 'cerrado');
  if (idDocente) q = q.eq('id_docente', idDocente);
  return q;
}

async function docentesDe(idEstudiante) {
  const parts = await db.from('participantes').select('id_proyecto').eq('id_estudiante', idEstudiante);
  if (!parts.length) return [];
  const ps = await db.from('proyectos').select('id_docente').in('id_proyecto', parts.map((p) => p.id_proyecto));
  const usuarios = await usuariosPorIds(ps.map((p) => p.id_docente));
  return [...usuarios.values()].sort((a, b) => nombreCompleto(a).localeCompare(nombreCompleto(b), 'es'));
}

/*
 * RF-72: estadísticas del estudiante. Sin docente: vista global (blandas con todos los proyectos
 * cerrados; duras agrupadas por nombre). Con docente: solo los proyectos de ese docente.
 * anio: filtra los proyectos por año de su fecha de cierre (vista de detalles).
 */
async function estadisticas(idEstudiante, { idDocente = null, anio = null } = {}) {
  const proys = await proyectosCerradosDe(idEstudiante, idDocente);
  const conFechas = await (async () => {
    if (!proys.length) return [];
    const periodos = await db.from('periodos_evaluacion').select('id_proyecto,fecha_fin').in('id_proyecto', proys.map((p) => p.id_proyecto));
    return proys.map((p) => ({ ...p, fechaFinal: periodos.filter((x) => x.id_proyecto === p.id_proyecto).reduce((m, x) => (!m || x.fecha_fin > m ? x.fecha_fin : m), p.fecha_creacion) }));
  })();
  const anios = unicos(conFechas.map((p) => new Date(p.fechaFinal).getFullYear())).sort((a, b) => b - a);
  const seleccion = conFechas.filter((p) => !anio || new Date(p.fechaFinal).getFullYear() === Number(anio)).sort((a, b) => new Date(a.fechaFinal) - new Date(b.fechaFinal));
  const ids = seleccion.map((p) => p.id_proyecto);
  const [blandasCat, cuest, rpb, rpd] = await Promise.all([
    habilidadesSrv.blandas(),
    db.from('resultados_iniciales').select('*').eq('id_estudiante', idEstudiante),
    ids.length ? db.from('resultados_proyecto_blandas').select('*').eq('id_estudiante', idEstudiante).in('id_proyecto', ids) : [],
    ids.length ? db.from('resultados_proyecto_duras').select('*').eq('id_estudiante', idEstudiante).in('id_proyecto', ids) : [],
  ]);
  const cuestPor = mapaPor(cuest, 'id_blanda');
  const blandas = blandasCat.map((b) => {
    const proms = rpb.filter((r) => r.id_blanda === b.id_blanda).map((r) => Number(r.promedio));
    const c = cuestPor.get(b.id_blanda);
    const r = calificacionBlanda(c ? Number(c.valor) : null, proms);
    return { id: b.id_blanda, nombre: b.nombre, cuestionario: c ? Number(c.valor) : null, promedioProyectos: r.promedioProyectos, valor: r.valor, estado: r.estado, nivel: etiquetaPromedio(r.valor) };
  });
  const habs = rpd.length ? await db.from('habilidades_duras').select('id_habilidad,nombre').in('id_habilidad', unicos(rpd.map((r) => r.id_habilidad))) : [];
  const nombreHab = mapaPor(habs, 'id_habilidad');
  const grupos = agruparPor(rpd, (r) => (idDocente ? String(r.id_habilidad) : normalizar(nombreHab.get(r.id_habilidad)?.nombre)));
  const duras = [...grupos.entries()].map(([clave, filas]) => {
    const acc = acumuladoDura(filas.map((f) => ({ calificacion: f.calificacion === null ? null : Number(f.calificacion), estado: f.estado })));
    return { clave, nombre: nombreHab.get(filas[0].id_habilidad)?.nombre || '—', valor: acc.valor, estado: acc.estado, nivel: etiquetaPromedio(acc.valor), proyectos: filas.length };
  }).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  // Series por proyecto para la gráfica de detalles.
  const series = seleccion.map((p) => ({
    proyecto: p,
    blandas: Object.fromEntries(rpb.filter((r) => r.id_proyecto === p.id_proyecto).map((r) => [r.id_blanda, Number(r.promedio)])),
    duras: Object.fromEntries(rpd.filter((r) => r.id_proyecto === p.id_proyecto && r.calificacion !== null).map((r) => [nombreHab.get(r.id_habilidad)?.nombre || r.id_habilidad, Number(r.calificacion)])),
  }));
  return { blandas, duras, series, anios, tieneCuestionario: cuest.length > 0 };
}

// RF-73: historial de proyectos cerrados (con filtro de docente para la vista docente, RF-12).
async function historial(idEstudiante, { idDocente = null } = {}) {
  const proys = await proyectosCerradosDe(idEstudiante, idDocente);
  if (!proys.length) return [];
  const ids = proys.map((p) => p.id_proyecto);
  const [conPer, docentes, rpd, integrantes] = await Promise.all([
    proyectosSrv.listarEstudiante(idEstudiante, { estados: ['cerrado'] }),
    usuariosPorIds(proys.map((p) => p.id_docente)),
    db.from('resultados_proyecto_duras').select('id_proyecto,calificacion').eq('id_estudiante', idEstudiante).in('id_proyecto', ids),
    db.from('integrantes_equipo').select('id_proyecto,id_equipo,id_estudiante').in('id_proyecto', ids),
  ]);
  const fechas = mapaPor(conPer, 'id_proyecto');
  return proys.map((p) => {
    const mio = integrantes.find((i) => i.id_proyecto === p.id_proyecto && i.id_estudiante === idEstudiante);
    const tam = mio ? integrantes.filter((i) => i.id_equipo === mio.id_equipo).length : 0;
    const prom = promedio(rpd.filter((r) => r.id_proyecto === p.id_proyecto && r.calificacion !== null).map((r) => Number(r.calificacion)));
    return { ...p, docente: docentes.get(p.id_docente), tamanoEquipo: tam, promedioDuras: prom, fechaFinal: fechas.get(p.id_proyecto)?.fechaFinal };
  }).sort((a, b) => new Date(b.fechaFinal) - new Date(a.fechaFinal));
}

// Detalle de un proyecto cerrado para el estudiante: evaluaciones individuales sin evaluador (RF-50, RF-65, RF-73).
async function detalleHistorial(idEstudiante, proyecto) {
  const [duras, blandas, rpd, rpb, cd, cb, docente] = await Promise.all([
    habilidadesSrv.delProyecto(proyecto.id_proyecto),
    habilidadesSrv.blandasDelProyecto(proyecto.id_proyecto),
    db.from('resultados_proyecto_duras').select('*').eq('id_proyecto', proyecto.id_proyecto).eq('id_estudiante', idEstudiante),
    db.from('resultados_proyecto_blandas').select('*').eq('id_proyecto', proyecto.id_proyecto).eq('id_estudiante', idEstudiante),
    db.from('calificaciones_duras').select('id_habilidad,tipo,valor').eq('id_proyecto', proyecto.id_proyecto).eq('id_evaluado', idEstudiante),
    db.from('calificaciones_blandas').select('id_blanda,valor').eq('id_proyecto', proyecto.id_proyecto).eq('id_evaluado', idEstudiante),
    db.from('usuarios').select('nombre,apellidos').eq('id_usuario', proyecto.id_docente).maybeSingle(),
  ]);
  const ordenar = (xs) => [...xs].sort((a, b) => b - a);
  return {
    docente,
    duras: duras.map((h) => {
      const r = rpd.find((x) => x.id_habilidad === h.id_habilidad) || {};
      const co = cd.filter((c) => c.id_habilidad === h.id_habilidad && c.tipo === 'coevaluacion').map((c) => c.valor);
      return {
        habilidad: h, auto: r.autoevaluacion ?? null, co: r.prom_coevaluacion ?? null, coValores: ordenar(co), numCo: co.length,
        docente: r.eval_docente ?? null, final: r.calificacion ?? null, estado: r.estado || 'pendiente',
      };
    }),
    blandas: blandas.map((b) => {
      const r = rpb.find((x) => x.id_blanda === b.id_blanda);
      const vals = cb.filter((c) => c.id_blanda === b.id_blanda).map((c) => c.valor);
      return { blanda: b, promedio: r ? Number(r.promedio) : null, valores: ordenar(vals), num: vals.length };
    }),
  };
}

// Proyectos y equipos compartidos (RF-11, RF-12, RF-13).
async function proyectosCompartidos(idA, idB) {
  const [a, b] = await Promise.all([
    db.from('participantes').select('id_proyecto').eq('id_estudiante', idA),
    db.from('participantes').select('id_proyecto').eq('id_estudiante', idB),
  ]);
  const comunes = a.map((x) => x.id_proyecto).filter((id) => b.some((y) => y.id_proyecto === id));
  return comunes.length ? db.from('proyectos').select('id_proyecto,nombre,estado,id_docente').in('id_proyecto', comunes) : [];
}

async function participaConDocente(idEstudiante, idDocente) {
  const ps = await db.from('proyectos').select('id_proyecto').eq('id_docente', idDocente);
  if (!ps.length) return [];
  const parts = await db.from('participantes').select('id_proyecto').eq('id_estudiante', idEstudiante).in('id_proyecto', ps.map((p) => p.id_proyecto));
  if (!parts.length) return [];
  return db.from('proyectos').select('*').in('id_proyecto', parts.map((p) => p.id_proyecto)).order('fecha_creacion', { asc: false });
}

module.exports = {
  calcularFilas, guardarResultados, cerrarProyecto, estadisticas, historial, detalleHistorial, docentesDe,
  proyectosCompartidos, participaConDocente, actualizarAcumuladoBlanda,
};
