'use strict';
// Validaciones de datos de usuario (RF-02, RF-03, RF-14, RF-90, RF-92) y utilidades.
const crypto = require('node:crypto');

const REGEX_EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const REGEX_HEX = /^#[0-9A-Fa-f]{6}$/;

const limpiar = (v) => (typeof v === 'string' ? v.trim() : '');

function validarEmail(email) {
  const e = limpiar(email).toLowerCase();
  if (!e) return { error: 'Escribe tu correo electrónico.' };
  if (e.length > 254 || !REGEX_EMAIL.test(e)) return { error: 'Escribe un correo con formato válido (usuario@dominio.com).' };
  return { valor: e };
}

// Teléfono opcional: 10 dígitos; se aceptan espacios y guiones al capturar.
function validarTelefono(tel) {
  const t = limpiar(tel);
  if (!t) return { valor: null };
  const digitos = t.replace(/[\s\-().]/g, '');
  if (!/^[0-9]{10}$/.test(digitos)) return { error: 'El teléfono debe tener 10 dígitos.' };
  return { valor: digitos };
}

function validarPassword(p) {
  if (typeof p !== 'string' || p.length < 8) return { error: 'La contraseña debe tener al menos 8 caracteres.' };
  if (p.length > 72) return { error: 'La contraseña no puede superar 72 caracteres.' };
  return { valor: p };
}

function validarTexto(v, { nombre, max, requerido = true }) {
  const t = limpiar(v);
  if (!t) return requerido ? { error: `Escribe ${nombre}.` } : { valor: null };
  if (t.length > max) return { error: `${nombre[0].toUpperCase() + nombre.slice(1)} no puede superar ${max} caracteres.` };
  return { valor: t };
}

function validarFrase(v) {
  const t = typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim() : '';
  if (!t) return { valor: null };
  if ([...t].length > 150) return { error: 'La frase personal no puede superar 150 caracteres.' };
  return { valor: t };
}

function validarColor(v) {
  const t = limpiar(v);
  if (!REGEX_HEX.test(t)) return { error: 'Usa el formato hexadecimal #RRGGBB.' };
  return { valor: t.toUpperCase() };
}

// Texto blanco o negro sobre un color, el de mayor contraste (RF-92).
function textoLegible(hex) {
  const canal = (i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const L = 0.2126 * canal(1) + 0.7152 * canal(3) + 0.0722 * canal(5);
  const contrasteBlanco = 1.05 / (L + 0.05);
  const contrasteNegro = (L + 0.05) / 0.05;
  return contrasteBlanco >= contrasteNegro ? '#FFFFFF' : '#111827';
}

// Foto de perfil (RF-14): JPG, PNG o WebP de máximo 5 MB, verificada por su contenido.
function validarFoto(archivo) {
  if (!archivo) return { error: 'Selecciona una foto.' };
  if (archivo.datos.length > 5 * 1024 * 1024) return { error: 'La foto supera 5 MB. Elige una imagen más ligera.' };
  const d = archivo.datos;
  let tipo = null;
  if (d[0] === 0xff && d[1] === 0xd8 && d[2] === 0xff) tipo = { mime: 'image/jpeg', ext: 'jpg' };
  else if (d.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) tipo = { mime: 'image/png', ext: 'png' };
  else if (d.slice(0, 4).toString('ascii') === 'RIFF' && d.slice(8, 12).toString('ascii') === 'WEBP') tipo = { mime: 'image/webp', ext: 'webp' };
  if (!tipo) return { error: 'Formato no permitido: la foto debe ser JPG, PNG o WebP.' };
  return { valor: tipo };
}

const ALFABETO_CODIGO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function generarCodigoAcceso() {
  const bytes = crypto.randomBytes(8);
  return Array.from(bytes, (b) => ALFABETO_CODIGO[b % ALFABETO_CODIGO.length]).join('');
}

function normalizarCodigo(c) {
  return limpiar(c).toUpperCase().replace(/[\s-]/g, '');
}

const sha256 = (t) => crypto.createHash('sha256').update(t).digest('hex');

// Fecha y hora local de un <input type="datetime-local"> o "date" a ISO (zona del servidor configurable).
function fechaLocalAIso(valor, finDelDia = false) {
  const t = limpiar(valor);
  if (!t) return null;
  const solo = /^\d{4}-\d{2}-\d{2}$/.test(t);
  const conHora = solo ? `${t}T${finDelDia ? '23:59' : '00:00'}` : t;
  const tz = process.env.APP_TZ_OFFSET || '-06:00';
  const d = new Date(`${conHora}${conHora.length === 16 ? ':00' : ''}${tz}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

module.exports = {
  REGEX_EMAIL, validarEmail, validarTelefono, validarPassword, validarTexto, validarFrase, validarColor,
  textoLegible, validarFoto, generarCodigoAcceso, normalizarCodigo, sha256, fechaLocalAIso, limpiar,
};
