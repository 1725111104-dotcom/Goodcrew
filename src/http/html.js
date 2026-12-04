'use strict';
// Plantillas HTML con escape automático: todo valor interpolado se escapa salvo que sea seguro(...).

class HtmlSeguro {
  constructor(texto) { this.texto = texto; }
  toString() { return this.texto; }
}

function escapar(valor) {
  return String(valor)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function convertir(valor) {
  if (valor === null || valor === undefined || valor === false) return '';
  if (valor instanceof HtmlSeguro) return valor.texto;
  if (Array.isArray(valor)) return valor.map(convertir).join('');
  return escapar(valor);
}

function html(partes, ...valores) {
  let out = '';
  partes.forEach((p, i) => {
    out += p;
    if (i < valores.length) out += convertir(valores[i]);
  });
  return new HtmlSeguro(out);
}

const seguro = (texto) => new HtmlSeguro(String(texto));

module.exports = { html, seguro, escapar, HtmlSeguro };
