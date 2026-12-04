'use strict';
// Reglas de formación de equipos: tamaños (RF-36), validación (RF-35, RF-36, RF-38) y algoritmo de respaldo (RF-41).

const MINIMO = 2;

/*
 * Tamaños de equipo para n participantes con k integrantes por equipo:
 * ningún equipo supera k cuando es posible, la diferencia entre equipos es como máximo 1
 * y ninguno queda con menos de 2 integrantes.
 */
function tamanosEquipos(n, k) {
  if (!Number.isInteger(k) || k < MINIMO) throw new Error('El tamaño de equipo debe ser un entero mayor o igual a 2.');
  if (n < MINIMO) throw new Error('Se necesitan al menos 2 participantes para formar equipos.');
  let t = Math.ceil(n / k);
  while (t > 1 && Math.floor(n / t) < MINIMO) t--;
  const base = Math.floor(n / t);
  const extra = n % t;
  return Array.from({ length: t }, (_, i) => base + (i < extra ? 1 : 0));
}

// RF-38: sin duplicados, todos los asignados son participantes y ningún equipo con menos de 2.
function validarEdicion(equipos, participantes) {
  const errores = [];
  const vistos = new Set();
  const validos = new Set(participantes.map(String));
  equipos.forEach((eq, i) => {
    if (eq.length < MINIMO) errores.push(`El equipo ${i + 1} tiene menos de 2 integrantes.`);
    for (const id of eq) {
      const s = String(id);
      if (!validos.has(s)) errores.push(`Un integrante del equipo ${i + 1} no es participante del proyecto.`);
      if (vistos.has(s)) errores.push(`Un estudiante aparece en más de un equipo.`);
      vistos.add(s);
    }
  });
  return { valida: errores.length === 0, errores: [...new Set(errores)] };
}

// RF-35 y RF-36: además de lo anterior, todos asignados y tamaños con la menor diferencia posible.
function validarEstricta(equipos, participantes, k) {
  const base = validarEdicion(equipos, participantes);
  const errores = [...base.errores];
  const asignados = new Set(equipos.flat().map(String));
  if (participantes.some((p) => !asignados.has(String(p)))) errores.push('Hay estudiantes participantes sin equipo.');
  let esperado;
  try { esperado = tamanosEquipos(participantes.length, k); } catch (e) { errores.push(e.message); }
  if (esperado) {
    const a = equipos.map((e) => e.length).sort((x, y) => y - x).join(',');
    const b = [...esperado].sort((x, y) => y - x).join(',');
    if (a !== b) errores.push(`Los tamaños de equipo deben ser ${b.replace(/,/g, ', ')}.`);
  }
  return { valida: errores.length === 0, errores: [...new Set(errores)] };
}

function puntajeGeneral(est) {
  const vals = [...Object.values(est.duras || {}), ...Object.values(est.blandas || {})].filter((v) => typeof v === 'number');
  return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : 50;
}

function varianza(xs) {
  if (xs.length < 2) return 0;
  const m = xs.reduce((s, x) => s + x, 0) / xs.length;
  return xs.reduce((s, x) => s + (x - m) ** 2, 0) / xs.length;
}

// Desequilibrio: varianza entre equipos del promedio de cada habilidad y del puntaje general.
function desequilibrio(equipos, porId, habilidades) {
  let total = 0;
  const media = (eq, f) => {
    const v = eq.map((id) => f(porId.get(id))).filter((x) => typeof x === 'number');
    return v.length ? v.reduce((s, x) => s + x, 0) / v.length : 50;
  };
  for (const h of habilidades) total += varianza(equipos.map((eq) => media(eq, (e) => (e.duras || {})[h] ?? (e.blandas || {})[h])));
  total += 2 * varianza(equipos.map((eq) => media(eq, puntajeGeneral)));
  return total;
}

/*
 * Algoritmo de respaldo (RF-41): reparte por nivel en serpiente (el mejor de cada ronda
 * cambia de equipo) y después intercambia estudiantes mientras mejore el equilibrio
 * de cada habilidad requerida (RF-34).
 * estudiantes: [{ id, duras: {idHab: valor}, blandas: {idBlanda: valor} }]
 */
function generarRespaldo(estudiantes, k) {
  const tamanos = tamanosEquipos(estudiantes.length, k);
  const ordenados = [...estudiantes].sort((a, b) => puntajeGeneral(b) - puntajeGeneral(a) || String(a.id).localeCompare(String(b.id)));
  const equipos = tamanos.map(() => []);
  let i = 0;
  let dir = 1;
  for (const e of ordenados) {
    let intentos = 0;
    while (equipos[i].length >= tamanos[i] && intentos++ < equipos.length * 2) {
      i += dir;
      if (i >= equipos.length || i < 0) { dir *= -1; i += dir; }
    }
    equipos[i].push(e.id);
    i += dir;
    if (i >= equipos.length || i < 0) { dir *= -1; i += dir; }
  }
  const porId = new Map(estudiantes.map((e) => [e.id, e]));
  const habilidades = [...new Set(estudiantes.flatMap((e) => [...Object.keys(e.duras || {}).map((h) => h), ...Object.keys(e.blandas || {})]))];
  let actual = desequilibrio(equipos, porId, habilidades);
  for (let ronda = 0; ronda < 30; ronda++) {
    let mejoro = false;
    for (let a = 0; a < equipos.length; a++) {
      for (let b = a + 1; b < equipos.length; b++) {
        for (let x = 0; x < equipos[a].length; x++) {
          for (let y = 0; y < equipos[b].length; y++) {
            [equipos[a][x], equipos[b][y]] = [equipos[b][y], equipos[a][x]];
            const nuevo = desequilibrio(equipos, porId, habilidades);
            if (nuevo + 1e-9 < actual) { actual = nuevo; mejoro = true; }
            else [equipos[a][x], equipos[b][y]] = [equipos[b][y], equipos[a][x]];
          }
        }
      }
    }
    if (!mejoro) break;
  }
  return equipos;
}

// Promedio del equipo por habilidad requerida y avisos (ningún integrante Bueno o superior).
function resumenEquipo(integrantes, habilidades) {
  return habilidades.map((h) => {
    const vals = integrantes.map((e) => (e.duras || {})[h.id]).filter((v) => typeof v === 'number');
    const prom = vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
    return { id: h.id, nombre: h.nombre, promedio: prom, sinNivelBueno: vals.length > 0 ? vals.every((v) => Math.round(v) < 63) : false };
  });
}

module.exports = { MINIMO, tamanosEquipos, validarEdicion, validarEstricta, generarRespaldo, resumenEquipo, puntajeGeneral };
