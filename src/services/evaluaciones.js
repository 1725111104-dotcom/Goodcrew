'use strict';
// Módulos 6 y 7: cuestionario inicial, autoevaluación, coevaluaciones, evaluación docente y seguimiento.
const { db, ErrorBD } = require('../supabase/rest');
const { valorDeNivel, esNivelValido } = require('../logic/escala');
const { resultadosCuestionario } = require('../logic/calificaciones');
const { ErrorNegocio, mapaPor } = require('./comun');
const proyectos = require('./proyectos');
const habilidades = require('./habilidades');

const TOTAL_REACTIVOS = 45;
const POR_PAGINA = 9;
const OPCIONES_BESSI = [
  { valor: 1, etiqueta: 'No muy bien' },
  { valor: 2, etiqueta: 'Poco' },
  { valor: 3, etiqueta: 'Moderadamente' },
  { valor: 4, etiqueta: 'Bien' },
  { valor: 5, etiqueta: 'Muy bien' },
];

// ---------- Cuestionario inicial (RF-58 a RF-61) ----------
async function reactivos() {
  return db.from('reactivos_bessi').select('*').order('id_reactivo');
}

async function estadoCuestionario(idEstudiante) {
  const [lista, respuestas, resultados] = await Promise.all([
    db.from('reactivos_bessi').select('id_reactivo'),
    db.from('respuestas_cuestionario').select('id_reactivo,valor').eq('id_estudiante', idEstudiante),
    db.from('resultados_iniciales').select('id_blanda').eq('id_estudiante', idEstudiante).limit(1),
  ]);
  return {
    disponible: lista.length === TOTAL_REACTIVOS,
    respondidos: respuestas.length,
    respuestas: new Map(respuestas.map((r) => [r.id_reactivo, r.valor])),
    completo: resultados.length > 0,
  };
}

async function guardarPaginaCuestionario(idEstudiante, pagina, valores) {
  const estado = await estadoCuestionario(idEstudiante);
  if (estado.completo) throw new ErrorNegocio('Ya respondiste el cuestionario inicial.');
  if (!estado.disponible) throw new ErrorNegocio('El cuestionario aún no está disponible.');
  const desde = (pagina - 1) * POR_PAGINA + 1;
  const hasta = Math.min(pagina * POR_PAGINA, TOTAL_REACTIVOS);
  const filas = [];
  for (let id = desde; id <= hasta; id++) {
    const val = Number(valores[`r${id}`]);
    if (!Number.isInteger(val) || val < 1 || val > 5) throw new ErrorNegocio('Responde todos los reactivos de esta página para continuar.');
    filas.push({ id_estudiante: idEstudiante, id_reactivo: id, valor: val });
  }
  await db.insert('respuestas_cuestionario', filas, { upsert: true, onConflict: 'id_estudiante,id_reactivo' });
  const respuestas = await db.from('respuestas_cuestionario').select('id_reactivo,valor').eq('id_estudiante', idEstudiante);
  if (respuestas.length < TOTAL_REACTIVOS) return { completo: false };
  const lista = await reactivos();
  const resultados = resultadosCuestionario(respuestas, new Map(lista.map((r) => [r.id_reactivo, r.id_blanda])));
  await db.insert('resultados_iniciales', resultados.map((r) => ({ id_estudiante: idEstudiante, ...r })), { upsert: true, onConflict: 'id_estudiante,id_blanda' });
  return { completo: true };
}

// ---------- Reglas de habilitación ----------
function periodoAbierto(proyecto, tipo) {
  return proyectos.estadoPeriodo(proyecto.periodo[tipo], proyecto) === 'abierto';
}

// RF-45: autoevaluación antes de generar equipos; quien se une tarde puede hacerla mientras siga Activa.
async function permisoAutoevaluacion(proyecto, idEstudiante) {
  if (proyecto.estado !== 'activo') return { permitido: false, motivo: 'La autoevaluación se realiza mientras la actividad está Activa.' };
  const part = await proyectos.participacion(proyecto.id_proyecto, idEstudiante);
  if (!part) return { permitido: false, motivo: 'No participas en esta actividad.' };
  if (proyecto.equipos_confirmados) {
    const eq = await db.from('equipos').select('fecha_confirmacion').eq('id_proyecto', proyecto.id_proyecto).order('fecha_confirmacion').limit(1);
    const tarde = eq.length && new Date(part.fecha_union) > new Date(eq[0].fecha_confirmacion);
    if (tarde) return { permitido: true, tardio: true };
    return { permitido: false, motivo: 'Los equipos ya se formaron; la autoevaluación se cerró.' };
  }
  if (!periodoAbierto(proyecto, 'autoevaluacion_dura')) {
    const est = proyectos.estadoPeriodo(proyecto.periodo.autoevaluacion_dura, proyecto);
    return { permitido: false, motivo: est === 'programado' ? 'El periodo de autoevaluación aún no inicia.' : 'El periodo de autoevaluación terminó.' };
  }
  return { permitido: true };
}

function leerNiveles(datos, ids, { todos = true } = {}) {
  const out = [];
  for (const id of ids) {
    const nivel = datos[`n_${id}`];
    if (!nivel) {
      if (todos) throw new ErrorNegocio('Selecciona un nivel para cada habilidad.');
      continue;
    }
    if (!esNivelValido(nivel)) throw new ErrorNegocio('Nivel de escala inválido.');
    out.push({ id, nivel, valor: valorDeNivel(nivel) });
  }
  return out;
}

async function insertarCalificaciones(tabla, filas) {
  try {
    await db.insert(tabla, filas);
  } catch (e) {
    if (e instanceof ErrorBD && e.codigo === '23505') throw new ErrorNegocio('Esa evaluación ya estaba registrada: cada evaluación se guarda una sola vez.');
    throw e;
  }
}

// RF-45, RF-46
async function guardarAutoevaluacion(estudiante, proyecto, datos) {
  const permiso = await permisoAutoevaluacion(proyecto, estudiante.id_usuario);
  if (!permiso.permitido) throw new ErrorNegocio(permiso.motivo);
  const duras = await habilidades.delProyecto(proyecto.id_proyecto);
  if (!duras.length) throw new ErrorNegocio('Esta actividad no tiene habilidades duras para autoevaluar.');
  const niveles = leerNiveles(datos, duras.map((h) => h.id_habilidad));
  const porId = mapaPor(duras, 'id_habilidad');
  await insertarCalificaciones('calificaciones_duras', niveles.map((n) => ({
    id_proyecto: proyecto.id_proyecto, id_habilidad: n.id, id_version: porId.get(n.id).id_version,
    id_evaluador: estudiante.id_usuario, id_evaluado: estudiante.id_usuario, tipo: 'autoevaluacion', nivel: n.nivel, valor: n.valor,
  })));
}

async function autoevaluacionesDe(idProyecto, idEstudiante) {
  return db.from('calificaciones_duras').select('id_habilidad,nivel,valor,fecha').eq('id_proyecto', idProyecto).eq('id_evaluado', idEstudiante).eq('tipo', 'autoevaluacion');
}

// RF-47, RF-48, RF-62 a RF-64: el compañero debe ser del mismo equipo y distinto del evaluador.
async function validarCompanero(proyecto, evaluador, idEvaluado) {
  if (proyecto.estado !== 'finalizado') throw new ErrorNegocio('Las coevaluaciones se abren cuando la actividad pasa a Finalizada.');
  if (String(evaluador.id_usuario) === String(idEvaluado)) throw new ErrorNegocio('No puedes coevaluarte a ti mismo.');
  const equipo = await proyectos.equipoDe(proyecto.id_proyecto, evaluador.id_usuario);
  if (!equipo || !equipo.integrantes.some((u) => String(u.id_usuario) === String(idEvaluado))) {
    throw new ErrorNegocio('Solo puedes coevaluar a los integrantes de tu equipo.');
  }
  return Number(idEvaluado);
}

// RF-47, RF-50, RF-51
async function guardarCoevaluacionDura(estudiante, proyecto, idEvaluado, datos) {
  const evaluado = await validarCompanero(proyecto, estudiante, idEvaluado);
  if (!periodoAbierto(proyecto, 'coevaluacion_dura')) throw new ErrorNegocio('El periodo de coevaluación de habilidades duras no está abierto.');
  const duras = await habilidades.delProyecto(proyecto.id_proyecto);
  const niveles = leerNiveles(datos, duras.map((h) => h.id_habilidad));
  const porId = mapaPor(duras, 'id_habilidad');
  await insertarCalificaciones('calificaciones_duras', niveles.map((n) => ({
    id_proyecto: proyecto.id_proyecto, id_habilidad: n.id, id_version: porId.get(n.id).id_version,
    id_evaluador: estudiante.id_usuario, id_evaluado: evaluado, tipo: 'coevaluacion', nivel: n.nivel, valor: n.valor,
  })));
}

// RF-63, RF-65, RF-66, RF-69
async function guardarCoevaluacionBlanda(estudiante, proyecto, idEvaluado, datos) {
  const evaluado = await validarCompanero(proyecto, estudiante, idEvaluado);
  if (!periodoAbierto(proyecto, 'coevaluacion_blanda')) throw new ErrorNegocio('El periodo de coevaluación de habilidades blandas no está abierto.');
  const blandas = await habilidades.blandasDelProyecto(proyecto.id_proyecto);
  const niveles = leerNiveles(datos, blandas.map((b) => b.id_blanda));
  await insertarCalificaciones('calificaciones_blandas', niveles.map((n) => ({
    id_proyecto: proyecto.id_proyecto, id_blanda: n.id, id_evaluador: estudiante.id_usuario, id_evaluado: evaluado, nivel: n.nivel, valor: n.valor,
  })));
}

// Estado de las coevaluaciones que el estudiante debe hacer (sin mostrar lo que otros le asignaron).
async function coevaluacionesPendientes(estudiante, proyecto) {
  const equipo = await proyectos.equipoDe(proyecto.id_proyecto, estudiante.id_usuario);
  if (!equipo) return { equipo: null, companeros: [] };
  const [duras, blandas, dadasD, dadasB] = await Promise.all([
    habilidades.delProyecto(proyecto.id_proyecto),
    habilidades.blandasDelProyecto(proyecto.id_proyecto),
    db.from('calificaciones_duras').select('id_evaluado,id_habilidad,nivel').eq('id_proyecto', proyecto.id_proyecto).eq('id_evaluador', estudiante.id_usuario).eq('tipo', 'coevaluacion'),
    db.from('calificaciones_blandas').select('id_evaluado,id_blanda,nivel').eq('id_proyecto', proyecto.id_proyecto).eq('id_evaluador', estudiante.id_usuario),
  ]);
  const companeros = equipo.integrantes.filter((u) => u.id_usuario !== estudiante.id_usuario).map((u) => {
    const d = dadasD.filter((x) => x.id_evaluado === u.id_usuario);
    const b = dadasB.filter((x) => x.id_evaluado === u.id_usuario);
    const durasCompleta = duras.length === 0 || d.length >= duras.length;
    const blandasCompleta = blandas.length === 0 || b.length >= blandas.length;
    return {
      usuario: u,
      duras: Object.fromEntries(d.map((x) => [x.id_habilidad, x.nivel])),
      blandas: Object.fromEntries(b.map((x) => [x.id_blanda, x.nivel])),
      durasCompleta, blandasCompleta, completa: durasCompleta && blandasCompleta,
    };
  });
  return { equipo, companeros, duras, blandas };
}

// RF-49, RF-50, RF-51: el docente puede guardar habilidad por habilidad; cada una una sola vez.
async function guardarEvaluacionDocente(docente, proyecto, idEstudiante, datos) {
  if (proyecto.estado !== 'finalizado') throw new ErrorNegocio('La evaluación docente se abre cuando la actividad pasa a Finalizada.');
  if (!periodoAbierto(proyecto, 'docente_dura')) throw new ErrorNegocio('El periodo de evaluación docente no está abierto.');
  const equipo = await proyectos.equipoDe(proyecto.id_proyecto, idEstudiante);
  if (!equipo) throw new ErrorNegocio('El estudiante no pertenece a un equipo de esta actividad.');
  const duras = await habilidades.delProyecto(proyecto.id_proyecto);
  const ya = await db.from('calificaciones_duras').select('id_habilidad').eq('id_proyecto', proyecto.id_proyecto).eq('id_evaluado', idEstudiante).eq('tipo', 'docente');
  const hechas = new Set(ya.map((x) => x.id_habilidad));
  const niveles = leerNiveles(datos, duras.map((h) => h.id_habilidad).filter((id) => !hechas.has(id)), { todos: false });
  if (!niveles.length) throw new ErrorNegocio('Selecciona un nivel en al menos una habilidad sin evaluar.');
  const porId = mapaPor(duras, 'id_habilidad');
  await insertarCalificaciones('calificaciones_duras', niveles.map((n) => ({
    id_proyecto: proyecto.id_proyecto, id_habilidad: n.id, id_version: porId.get(n.id).id_version,
    id_evaluador: docente.id_usuario, id_evaluado: Number(idEstudiante), tipo: 'docente', nivel: n.nivel, valor: n.valor,
  })));
}

/*
 * RF-57 y RF-89: estado de cumplimiento por estudiante y por equipo. Solo cuenta evaluaciones
 * esperadas contra registradas; nunca muestra quién asignó cada coevaluación.
 */
async function seguimiento(proyecto) {
  const [equipos, parts, duras, blandas, cd, cb] = await Promise.all([
    proyectos.equiposConIntegrantes(proyecto.id_proyecto),
    proyectos.participantes(proyecto.id_proyecto),
    habilidades.delProyecto(proyecto.id_proyecto),
    habilidades.blandasDelProyecto(proyecto.id_proyecto),
    db.from('calificaciones_duras').select('id_evaluador,id_evaluado,id_habilidad,tipo,nivel').eq('id_proyecto', proyecto.id_proyecto),
    db.from('calificaciones_blandas').select('id_evaluador,id_evaluado').eq('id_proyecto', proyecto.id_proyecto),
  ]);
  const nD = duras.length;
  const nB = blandas.length;
  const cuenta = (filtro) => cd.filter(filtro).length;
  const estudiantes = parts.map((p) => {
    const id = p.id_estudiante;
    const eq = equipos.find((e) => e.integrantes.some((u) => u.id_usuario === id));
    const comp = eq ? eq.integrantes.length - 1 : 0;
    return {
      usuario: p.usuario,
      equipo: eq || null,
      auto: { hechas: cuenta((c) => c.tipo === 'autoevaluacion' && c.id_evaluado === id), esperadas: nD },
      coDuras: { hechas: cuenta((c) => c.tipo === 'coevaluacion' && c.id_evaluador === id), esperadas: comp * nD },
      coBlandas: { hechas: cb.filter((c) => c.id_evaluador === id).length, esperadas: comp * nB },
      docente: { hechas: cuenta((c) => c.tipo === 'docente' && c.id_evaluado === id), esperadas: eq ? nD : 0 },
      docentePorHabilidad: Object.fromEntries(cd.filter((c) => c.tipo === 'docente' && c.id_evaluado === id).map((c) => [c.id_habilidad, c.nivel])),
    };
  });
  const suma = (lista, k) => lista.reduce((s, e) => ({ hechas: s.hechas + e[k].hechas, esperadas: s.esperadas + e[k].esperadas }), { hechas: 0, esperadas: 0 });
  const porEquipo = equipos.map((e) => {
    const miembros = estudiantes.filter((x) => x.equipo && x.equipo.id_equipo === e.id_equipo);
    return { equipo: e, coDuras: suma(miembros, 'coDuras'), coBlandas: suma(miembros, 'coBlandas'), docente: suma(miembros, 'docente'), auto: suma(miembros, 'auto') };
  });
  const totales = { auto: suma(estudiantes, 'auto'), coDuras: suma(estudiantes, 'coDuras'), coBlandas: suma(estudiantes, 'coBlandas'), docente: suma(estudiantes, 'docente') };
  return { estudiantes, porEquipo, totales, duras, blandas };
}

const completo = (x) => x.esperadas === 0 || x.hechas >= x.esperadas;
const porcentaje = (x) => (x.esperadas ? Math.round((100 * x.hechas) / x.esperadas) : 100);

module.exports = {
  TOTAL_REACTIVOS, POR_PAGINA, OPCIONES_BESSI, reactivos, estadoCuestionario, guardarPaginaCuestionario,
  periodoAbierto, permisoAutoevaluacion, guardarAutoevaluacion, autoevaluacionesDe, guardarCoevaluacionDura,
  guardarCoevaluacionBlanda, coevaluacionesPendientes, guardarEvaluacionDocente, seguimiento, completo, porcentaje,
};
