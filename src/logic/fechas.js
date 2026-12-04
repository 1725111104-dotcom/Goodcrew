'use strict';
// Formato de fechas para la interfaz (zona horaria configurable con APP_TZ).
const ZONA = process.env.APP_TZ || 'America/Mexico_City';

function partes(iso) {
  const d = new Date(iso);
  const f = new Intl.DateTimeFormat('es-MX', { timeZone: ZONA, year: '2-digit', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
  return Object.fromEntries(f.map((p) => [p.type, p.value]));
}

function fechaCorta(iso) {
  if (!iso) return '—';
  const p = partes(iso);
  return `${p.day}/${p.month}/${p.year}`;
}

function fechaHora(iso) {
  if (!iso) return '—';
  const p = partes(iso);
  return `${p.day}/${p.month}/${p.year} ${p.hour === '24' ? '00' : p.hour}:${p.minute}`;
}

function diaMes(iso) {
  if (!iso) return '—';
  const p = partes(iso);
  return `${p.day}/${p.month}`;
}

function mesAnio(iso) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('es-MX', { timeZone: ZONA, month: 'short', year: 'numeric' }).format(new Date(iso)).replace('.', '');
}

function mesAnioNumerico(iso) {
  if (!iso) return '';
  const d = new Intl.DateTimeFormat('es-MX', { timeZone: ZONA, month: '2-digit', year: 'numeric' }).formatToParts(new Date(iso));
  const o = Object.fromEntries(d.map((p) => [p.type, p.value]));
  return `${o.month}/${o.year}`;
}

// Valor para <input type="date"> en la zona configurada.
function valorInputFecha(iso) {
  if (!iso) return '';
  const d = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
  return d;
}

function relativa(iso, ahora = new Date()) {
  const seg = Math.round((ahora - new Date(iso)) / 1000);
  if (seg < 60) return 'ahora';
  const min = Math.round(seg / 60);
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  const dias = Math.round(h / 24);
  if (dias === 1) return 'ayer';
  if (dias < 7) return `${dias} días`;
  return diaMes(iso);
}

module.exports = { ZONA, fechaCorta, fechaHora, diaMes, mesAnio, mesAnioNumerico, valorInputFecha, relativa };
