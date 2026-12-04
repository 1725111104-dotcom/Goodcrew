'use strict';
// Cálculos de calificaciones: RF-52 a RF-56, RF-60, RF-67, RF-68, RF-70, RF-72 y RF-75.
const { redondear2 } = require('./escala');

const PESOS_DURA = { auto: 0.15, co: 0.5, docente: 0.35 };

function promedio(valores) {
  const v = (valores || []).filter((x) => x !== null && x !== undefined && !Number.isNaN(Number(x))).map(Number);
  if (!v.length) return null;
  return v.reduce((s, x) => s + x, 0) / v.length;
}

/*
 * Calificación de una habilidad dura en un proyecto.
 * - Con los tres componentes: 15% auto + 50% co + 35% docente (RF-53), estado definitivo.
 * - Si falta algún componente, su peso se reparte en proporción entre los disponibles (RF-54, RF-55, RF-56)
 *   y el resultado es parcial.
 * - Si falta la evaluación docente y no hay cierre excepcional, queda pendiente (RF-55).
 * - Sin ninguna puntuación, pendiente (RF-56).
 */
function calificacionDura({ auto = null, co = null, docente = null }, { cierreExcepcional = false } = {}) {
  const comps = { auto, co, docente };
  const disponibles = Object.keys(comps).filter((k) => comps[k] !== null && comps[k] !== undefined);
  if (disponibles.length === 0) return { calificacion: null, estado: 'pendiente' };
  if (comps.docente === null || comps.docente === undefined) {
    if (!cierreExcepcional) return { calificacion: null, estado: 'pendiente' };
  }
  const pesoTotal = disponibles.reduce((s, k) => s + PESOS_DURA[k], 0);
  const valor = disponibles.reduce((s, k) => s + (Number(comps[k]) * PESOS_DURA[k]) / pesoTotal, 0);
  return {
    calificacion: redondear2(valor),
    estado: disponibles.length === 3 ? 'definitivo' : 'parcial',
  };
}

/*
 * Cuestionario inicial (RF-60): promedio de reactivos (1–5) por habilidad,
 * puntuación = (promedio − 1) ÷ 4 × 100 y valor = 25 + 0.75 × puntuación.
 * respuestas: [{ id_reactivo, valor }], reactivos: Map/obj id_reactivo -> id_blanda
 */
function resultadosCuestionario(respuestas, dominioDe) {
  const porBlanda = new Map();
  for (const r of respuestas) {
    const b = dominioDe instanceof Map ? dominioDe.get(Number(r.id_reactivo)) : dominioDe[r.id_reactivo];
    if (!b) continue;
    if (!porBlanda.has(b)) porBlanda.set(b, []);
    porBlanda.get(b).push(Number(r.valor));
  }
  const out = [];
  for (const [id_blanda, valores] of porBlanda) {
    const prom = promedio(valores);
    const puntuacion = ((prom - 1) / 4) * 100;
    out.push({
      id_blanda,
      promedio: redondear2(prom),
      puntuacion: redondear2(puntuacion),
      valor: redondear2(25 + 0.75 * puntuacion),
    });
  }
  return out.sort((a, b) => a.id_blanda - b.id_blanda);
}

/*
 * Calificación vigente de una habilidad blanda (RF-68, RF-70, RF-72):
 * 20% cuestionario + 80% promedio de los promedios de proyectos cerrados.
 * Sin coevaluaciones válidas se conserva el cuestionario al 100% (estado inicial).
 */
function calificacionBlanda(valorCuestionario, promediosProyectos) {
  const prom = promedio(promediosProyectos);
  const hayCuest = valorCuestionario !== null && valorCuestionario !== undefined;
  if (prom === null) {
    if (!hayCuest) return { valor: null, estado: 'pendiente', promedioProyectos: null };
    return { valor: redondear2(Number(valorCuestionario)), estado: 'inicial', promedioProyectos: null };
  }
  if (!hayCuest) return { valor: redondear2(prom), estado: 'parcial', promedioProyectos: redondear2(prom) };
  return {
    valor: redondear2(0.2 * Number(valorCuestionario) + 0.8 * prom),
    estado: 'definitivo',
    promedioProyectos: redondear2(prom),
  };
}

/*
 * Nivel acumulado de una habilidad dura (RF-75): promedio aritmético de las calificaciones
 * (definitivas o parciales) obtenidas en los proyectos donde fue evaluada.
 */
function acumuladoDura(resultados) {
  const validos = (resultados || []).filter((r) => r.calificacion !== null && r.calificacion !== undefined);
  if (!validos.length) return { valor: null, estado: 'pendiente' };
  return {
    valor: redondear2(promedio(validos.map((r) => r.calificacion))),
    estado: validos.every((r) => r.estado === 'definitivo') ? 'definitivo' : 'parcial',
  };
}

module.exports = { PESOS_DURA, promedio, calificacionDura, resultadosCuestionario, calificacionBlanda, acumuladoDura };
