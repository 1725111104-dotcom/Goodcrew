'use strict';
// Escala de cuatro niveles (RF-44) y etiquetas de promedios (convenciones generales).

const NIVELES = [
  { clave: 'muy_bueno', etiqueta: 'Muy bueno', valor: 100 },
  { clave: 'bueno', etiqueta: 'Bueno', valor: 75 },
  { clave: 'regular', etiqueta: 'Regular', valor: 50 },
  { clave: 'malo', etiqueta: 'Malo', valor: 25 },
];

const POR_CLAVE = Object.fromEntries(NIVELES.map((n) => [n.clave, n]));

function valorDeNivel(clave) {
  const n = POR_CLAVE[clave];
  if (!n) throw new Error('Nivel de escala inválido.');
  return n.valor;
}

function esNivelValido(clave) {
  return Boolean(POR_CLAVE[clave]);
}

function etiquetaDeNivel(clave) {
  return POR_CLAVE[clave] ? POR_CLAVE[clave].etiqueta : '';
}

// Redondeo a dos decimales para almacenar (convenciones: se guardan con dos decimales).
function redondear2(x) {
  return Math.round((x + Number.EPSILON) * 100) / 100;
}

// Etiqueta de un promedio, aplicada sobre el valor mostrado (redondeado a entero).
function etiquetaPromedio(valor) {
  if (valor === null || valor === undefined || Number.isNaN(Number(valor))) return '';
  const v = Math.round(Number(valor));
  if (v >= 88) return 'Muy bueno';
  if (v >= 63) return 'Bueno';
  if (v >= 38) return 'Regular';
  return 'Malo';
}

function claveEtiqueta(etiqueta) {
  return { 'Muy bueno': 'muy_bueno', Bueno: 'bueno', Regular: 'regular', Malo: 'malo' }[etiqueta] || '';
}

module.exports = { NIVELES, valorDeNivel, esNivelValido, etiquetaDeNivel, redondear2, etiquetaPromedio, claveEtiqueta };
