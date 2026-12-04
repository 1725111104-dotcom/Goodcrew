'use strict';
// Módulo 10: notificaciones dentro de la plataforma. El envío por correo queda preparado en enviarCorreo().
const { db } = require('../supabase/rest');

/*
 * Punto único para enviar correos. Por ahora las notificaciones solo se muestran en la plataforma;
 * para activar el correo, implementa aquí el envío (por ejemplo con Resend o SMTP) y devuelve true.
 */
async function enviarCorreo(/* { para, asunto, texto } */) {
  return false;
}

/*
 * Crea notificaciones. Si traen clave_unica, una notificación repetida se ignora (RF-86).
 * lista: [{ id_usuario, id_proyecto, tipo, titulo, mensaje, clave_unica }]
 */
async function notificar(lista) {
  const filas = (Array.isArray(lista) ? lista : [lista]).filter(Boolean).map((n) => ({
    id_usuario: n.id_usuario,
    id_proyecto: n.id_proyecto || null,
    tipo: n.tipo,
    titulo: String(n.titulo).slice(0, 150),
    mensaje: n.mensaje,
    clave_unica: n.clave_unica ? String(n.clave_unica).slice(0, 120) : null,
  }));
  if (!filas.length) return [];
  const conClave = filas.filter((f) => f.clave_unica);
  const sinClave = filas.filter((f) => !f.clave_unica);
  const creadas = [];
  if (sinClave.length) creadas.push(...(await db.insert('notificaciones', sinClave)));
  if (conClave.length) creadas.push(...(await db.insert('notificaciones', conClave, { upsert: true, onConflict: 'clave_unica', ignorarDuplicados: true })));
  for (const n of creadas) {
    const usuario = await db.from('usuarios').select('email').eq('id_usuario', n.id_usuario).maybeSingle();
    if (usuario && (await enviarCorreo({ para: usuario.email, asunto: n.titulo, texto: n.mensaje }))) {
      await db.update('notificaciones', { enviada_correo: true }).eq('id_notificacion', n.id_notificacion);
    }
  }
  return creadas;
}

async function listar(idUsuario, limite = 50) {
  return db.from('notificaciones').select('*').eq('id_usuario', idUsuario).order('fecha', { asc: false }).limit(limite);
}

async function contarNoLeidas(idUsuario) {
  const filas = await db.from('notificaciones').select('id_notificacion').eq('id_usuario', idUsuario).eq('leida', false).limit(100);
  return filas.length;
}

async function marcarLeida(idUsuario, idNotificacion) {
  await db.update('notificaciones', { leida: true }).eq('id_usuario', idUsuario).eq('id_notificacion', idNotificacion);
}

async function marcarTodas(idUsuario) {
  await db.update('notificaciones', { leida: true }).eq('id_usuario', idUsuario).eq('leida', false);
}

module.exports = { notificar, listar, contarNoLeidas, marcarLeida, marcarTodas, enviarCorreo };
