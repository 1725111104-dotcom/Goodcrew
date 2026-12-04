'use strict';
// Tareas periódicas: aperturas de periodos (RF-85), recordatorios 48 h y 24 h (RF-86) y pendientes al cerrar un periodo (RF-87).
const { db } = require('../supabase/rest');
const { fechaHora } = require('../logic/fechas');
const { nombreCompleto } = require('./comun');
const proyectosSrv = require('./proyectos');
const evaluaciones = require('./evaluaciones');
const { notificar } = require('./notificaciones');
const { limpiarExpiradas } = require('./sesiones');

const HORA = 3600 * 1000;

function pendientesDe(tipo, e) {
  if (tipo === 'autoevaluacion_dura') return !evaluaciones.completo(e.auto);
  if (tipo === 'coevaluacion_dura') return !evaluaciones.completo(e.coDuras);
  if (tipo === 'coevaluacion_blanda') return !evaluaciones.completo(e.coBlandas);
  return false;
}

async function revisarProyecto(proyecto, ahora) {
  const seg = await evaluaciones.seguimiento(proyecto);
  const avisos = [];
  for (const periodo of proyecto.periodos) {
    const estado = proyectosSrv.estadoPeriodo(periodo, proyecto, ahora);
    const etiqueta = proyectosSrv.ETIQUETA_PERIODO[periodo.tipo];
    const claveFin = periodo.fecha_fin.slice(0, 16);
    const limite = fechaHora(periodo.fecha_fin);
    const esDocente = periodo.tipo === 'docente_dura';
    // En la autoevaluación solo cuentan quienes todavía pueden hacerla.
    let estudiantes = seg.estudiantes.filter((e) => (periodo.tipo === 'autoevaluacion_dura' ? !proyecto.equipos_confirmados || !e.equipo : Boolean(e.equipo)));
    if (periodo.tipo !== 'autoevaluacion_dura' && (periodo.tipo === 'coevaluacion_blanda' ? !seg.blandas.length : !seg.duras.length)) estudiantes = [];
    if (periodo.tipo === 'autoevaluacion_dura' && !seg.duras.length) estudiantes = [];
    const pendDocente = seg.estudiantes.filter((e) => e.equipo && !evaluaciones.completo(e.docente));

    if (estado === 'abierto') {
      // RF-85: apertura
      if (esDocente) {
        if (seg.duras.length) avisos.push({ id_usuario: proyecto.id_docente, id_proyecto: proyecto.id_proyecto, tipo: 'apertura', titulo: `Evaluación docente abierta · ${proyecto.nombre}`, mensaje: `Evalúa a los integrantes de los equipos de ${proyecto.nombre} antes del ${limite}.`, clave_unica: `apertura:${periodo.id_periodo}:${proyecto.id_docente}` });
      } else {
        for (const e of estudiantes) {
          avisos.push({ id_usuario: e.usuario.id_usuario, id_proyecto: proyecto.id_proyecto, tipo: 'apertura', titulo: `${etiqueta} abierta · ${proyecto.nombre}`, mensaje: `Realiza tu ${etiqueta.toLowerCase()} en ${proyecto.nombre} antes del ${limite}.`, clave_unica: `apertura:${periodo.id_periodo}:${e.usuario.id_usuario}` });
        }
      }
      // RF-86: recordatorios
      const faltan = new Date(periodo.fecha_fin) - ahora;
      const ventana = faltan <= 24 * HORA ? 24 : faltan <= 48 * HORA ? 48 : null;
      if (ventana) {
        if (esDocente) {
          if (pendDocente.length) avisos.push({ id_usuario: proyecto.id_docente, id_proyecto: proyecto.id_proyecto, tipo: `recordatorio_${ventana}h`, titulo: `Recordatorio · cierra en ${ventana} h`, mensaje: `Tienes ${pendDocente.length} evaluaciones docentes pendientes en ${proyecto.nombre}.`, clave_unica: `rec${ventana}:${periodo.id_periodo}:${proyecto.id_docente}:${claveFin}` });
        } else {
          for (const e of estudiantes.filter((x) => pendientesDe(periodo.tipo, x))) {
            avisos.push({ id_usuario: e.usuario.id_usuario, id_proyecto: proyecto.id_proyecto, tipo: `recordatorio_${ventana}h`, titulo: `Recordatorio · cierra en ${ventana} h`, mensaje: `Tienes pendiente tu ${etiqueta.toLowerCase()} en ${proyecto.nombre}. Cierra el ${limite}.`, clave_unica: `rec${ventana}:${periodo.id_periodo}:${e.usuario.id_usuario}:${claveFin}` });
          }
        }
      }
    }
    if (estado === 'vencido') {
      // RF-87: el periodo terminó con evaluaciones sin registrar.
      const faltantes = esDocente ? pendDocente : estudiantes.filter((x) => pendientesDe(periodo.tipo, x));
      if (faltantes.length) {
        const nombres = faltantes.map((e) => nombreCompleto(e.usuario)).join(', ');
        avisos.push({
          id_usuario: proyecto.id_docente, id_proyecto: proyecto.id_proyecto, tipo: 'pendientes',
          titulo: 'Periodo terminado con pendientes',
          mensaje: esDocente
            ? `${proyecto.nombre}: quedaron sin tu evaluación ${faltantes.length} estudiantes (${nombres}).`
            : `${proyecto.nombre}: ${faltantes.length} estudiantes no completaron la ${etiqueta.toLowerCase()} (${nombres}).`,
          clave_unica: `fin:${periodo.id_periodo}:${claveFin}`,
        });
      }
    }
  }
  if (avisos.length) await notificar(avisos);
}

async function ejecutar(ahora = new Date()) {
  const lista = await db.from('proyectos').select('*').in('estado', ['activo', 'finalizado']);
  for (const p of lista) {
    try {
      const proyecto = await proyectosSrv.obtener(p.id_proyecto);
      await revisarProyecto(proyecto, ahora);
    } catch (e) {
      console.error(`[tareas] proyecto ${p.id_proyecto}:`, e.message);
    }
  }
  await limpiarExpiradas().catch(() => {});
}

let reloj = null;
function iniciar(minutos) {
  const correr = () => ejecutar().catch((e) => console.error('[tareas]', e.message));
  setTimeout(correr, 5000);
  reloj = setInterval(correr, Math.max(1, minutos) * 60 * 1000);
  reloj.unref();
}

module.exports = { ejecutar, iniciar, revisarProyecto };
