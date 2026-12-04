'use strict';
// Módulo 3: catálogo de habilidades duras por docente, catálogo global y catálogo fijo de blandas.
const { db, ErrorBD } = require('../supabase/rest');
const v = require('../logic/validacion');
const { ErrorNegocio, mapaPor, agruparPor, usuariosPorIds, nombreDocente } = require('./comun');

const normalizar = (s) => String(s || '').trim().toLowerCase();

async function blandas() {
  return db.from('habilidades_blandas').select('*').order('id_blanda');
}

async function conVersionVigente(habilidades) {
  if (!habilidades.length) return [];
  const versiones = await db.from('versiones_habilidad').select('*').in('id_habilidad', habilidades.map((h) => h.id_habilidad)).eq('vigente', true);
  const porHab = mapaPor(versiones, 'id_habilidad');
  return habilidades.map((h) => ({ ...h, version: porHab.get(h.id_habilidad) || null }));
}

async function propias(idDocente, { soloHabilitadas = false } = {}) {
  let q = db.from('habilidades_duras').select('*').eq('id_docente', idDocente).order('nombre');
  if (soloHabilitadas) q = q.eq('habilitada', true);
  return conVersionVigente(await q);
}

// RF-15: catálogo global con las habilidades de los demás docentes, buscable por nombre.
async function global(idDocente, busqueda) {
  let q = db.from('habilidades_duras').select('*').neq('id_docente', idDocente).order('nombre').limit(100);
  const t = v.limpiar(busqueda);
  if (t) q = q.ilike('nombre', `%${t.replace(/[%*,()]/g, ' ')}%`);
  const lista = await conVersionVigente(await q);
  const docentes = await usuariosPorIds(lista.map((h) => h.id_docente));
  return lista.map((h) => ({ ...h, docente: nombreDocente(docentes.get(h.id_docente)) }));
}

function validar(datos) {
  const errores = {};
  const nombre = v.validarTexto(datos.nombre, { nombre: 'el nombre', max: 80 });
  const descripcion = v.validarTexto(datos.descripcion, { nombre: 'la descripción', max: 2000 });
  const criterios = v.validarTexto(datos.criterios, { nombre: 'los criterios de evaluación', max: 2000 });
  if (nombre.error) errores.nombre = nombre.error;
  if (descripcion.error) errores.descripcion = descripcion.error;
  if (criterios.error) errores.criterios = criterios.error;
  return { errores, valores: { nombre: nombre.valor, descripcion: descripcion.valor, criterios: criterios.valor } };
}

// RF-15, RF-16, RF-17, RF-22
async function crear(idDocente, datos) {
  const { errores, valores } = validar(datos);
  if (Object.keys(errores).length) return { errores };
  const propiasMismas = await db.from('habilidades_duras').select('id_habilidad,nombre').eq('id_docente', idDocente).eq('nombre_normalizado', normalizar(valores.nombre));
  if (propiasMismas.length) {
    return { errores: { nombre: `Ya tienes una habilidad llamada «${propiasMismas[0].nombre}». Usa la existente o cambia el nombre.` }, existente: propiasMismas[0] };
  }
  if (datos.continuar !== '1') {
    const otras = await db.from('habilidades_duras').select('*').neq('id_docente', idDocente).eq('nombre_normalizado', normalizar(valores.nombre)).limit(5);
    if (otras.length) {
      const lista = await conVersionVigente(otras);
      const docentes = await usuariosPorIds(lista.map((h) => h.id_docente));
      return { coincidencias: lista.map((h) => ({ ...h, docente: nombreDocente(docentes.get(h.id_docente)) })), valores };
    }
  }
  try {
    const r = await db.rpc('gc_crear_habilidad', { p_docente: idDocente, p_nombre: valores.nombre, p_descripcion: valores.descripcion, p_criterios: valores.criterios, p_origen: null });
    return { id: r.id_habilidad };
  } catch (e) {
    if (e instanceof ErrorBD && e.codigo === '23505') return { errores: { nombre: 'Ya tienes una habilidad con ese nombre.' } };
    throw e;
  }
}

// RF-17, RF-21
async function editar(idDocente, idHabilidad, datos) {
  const { errores, valores } = validar(datos);
  if (Object.keys(errores).length) return { errores };
  try {
    const r = await db.rpc('gc_editar_habilidad', { p_docente: idDocente, p_habilidad: idHabilidad, p_nombre: valores.nombre, p_descripcion: valores.descripcion, p_criterios: valores.criterios });
    return { nuevaVersion: r.nueva_version };
  } catch (e) {
    if (e instanceof ErrorBD && e.codigo === '23505') return { errores: { nombre: 'Ya tienes otra habilidad con ese nombre.' } };
    if (e instanceof ErrorBD && e.codigo === 'P0001') throw new ErrorNegocio(e.message);
    throw e;
  }
}

// RF-15, RF-20: habilitar o deshabilitar. Las actividades que ya la usan la conservan.
async function cambiarEstado(idDocente, idHabilidad, habilitada) {
  const r = await db.update('habilidades_duras', { habilitada }).eq('id_habilidad', idHabilidad).eq('id_docente', idDocente);
  if (!r.length) throw new ErrorNegocio('La habilidad no pertenece a tu catálogo.');
}

// RF-15: copia independiente de una habilidad del catálogo global.
async function copiar(idDocente, idOrigen) {
  const origen = await db.from('habilidades_duras').select('*').eq('id_habilidad', idOrigen).maybeSingle();
  if (!origen) throw new ErrorNegocio('La habilidad ya no existe.');
  if (origen.id_docente === idDocente) throw new ErrorNegocio('Esa habilidad ya está en tu catálogo.');
  const [conVer] = await conVersionVigente([origen]);
  const repetida = await db.from('habilidades_duras').select('nombre').eq('id_docente', idDocente).eq('nombre_normalizado', normalizar(origen.nombre)).maybeSingle();
  if (repetida) throw new ErrorNegocio(`Ya tienes una habilidad llamada «${repetida.nombre}». Cámbiale el nombre antes de copiar esta.`);
  const r = await db.rpc('gc_crear_habilidad', {
    p_docente: idDocente, p_nombre: origen.nombre,
    p_descripcion: conVer.version ? conVer.version.descripcion : '', p_criterios: conVer.version ? conVer.version.criterios : '',
    p_origen: origen.id_habilidad,
  });
  return r.id_habilidad;
}

async function obtenerPropia(idDocente, idHabilidad) {
  const h = await db.from('habilidades_duras').select('*').eq('id_habilidad', idHabilidad).eq('id_docente', idDocente).maybeSingle();
  if (!h) return null;
  const [conVer] = await conVersionVigente([h]);
  const versiones = await db.from('versiones_habilidad').select('*').eq('id_habilidad', idHabilidad).order('numero', { asc: false });
  return { ...conVer, versiones };
}

// Habilidades duras de un proyecto con la versión configurada.
async function delProyecto(idProyecto) {
  const filas = await db.from('proyecto_habilidades_duras').select('*').eq('id_proyecto', idProyecto);
  if (!filas.length) return [];
  const [habs, vers] = await Promise.all([
    db.from('habilidades_duras').select('*').in('id_habilidad', filas.map((f) => f.id_habilidad)),
    db.from('versiones_habilidad').select('*').in('id_version', filas.map((f) => f.id_version)),
  ]);
  const ph = mapaPor(habs, 'id_habilidad');
  const pv = mapaPor(vers, 'id_version');
  return filas
    .map((f) => ({ ...ph.get(f.id_habilidad), id_version: f.id_version, version: pv.get(f.id_version) }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

async function blandasDelProyecto(idProyecto) {
  const filas = await db.from('proyecto_habilidades_blandas').select('id_blanda').eq('id_proyecto', idProyecto);
  const todas = await blandas();
  const ids = new Set(filas.map((f) => f.id_blanda));
  return todas.filter((b) => ids.has(b.id_blanda));
}

module.exports = { blandas, propias, global, crear, editar, cambiarEstado, copiar, obtenerPropia, delProyecto, blandasDelProyecto, agruparPor };
