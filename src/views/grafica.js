'use strict';
// Gráfica de barras agrupadas en SVG (sin librerías) para la vista de detalles.
const { html, seguro, escapar } = require('../http/html');
const { mesAnio } = require('../logic/fechas');

const PALETA = ['#5046E5', '#F97316', '#047857', '#C4B5FD', '#38BDF8', '#E11D48', '#CA8A04', '#0F766E', '#7C3AED', '#64748B'];

/*
 * series: [{ proyecto, valores: { clave: numero } }], claves: [{ clave, nombre, color }]
 */
function graficaBarras(series, claves) {
  const ancho = 1200;
  const alto = 470;
  const izq = 70;
  const der = 30;
  const arriba = 40;
  const abajo = 70;
  const areaAlto = alto - arriba - abajo;
  const y = (v) => arriba + areaAlto - (Math.max(0, Math.min(100, v)) / 100) * areaAlto;
  const grupoAncho = (ancho - izq - der) / Math.max(1, series.length);
  const barra = Math.min(52, (grupoAncho * 0.7) / Math.max(1, claves.length));
  const sep = Math.min(12, barra * 0.25);
  let out = `<svg viewBox="0 0 ${ancho} ${alto}" role="img" aria-label="Promedios por actividad">`;
  for (const t of [25, 50, 75, 100]) {
    out += `<line x1="${izq}" x2="${ancho - der}" y1="${y(t)}" y2="${y(t)}" stroke="currentColor" stroke-opacity=".15" stroke-dasharray="5 6"/>`;
    out += `<text x="${izq - 14}" y="${y(t) + 5}" text-anchor="end" font-size="17">${t}</text>`;
  }
  out += `<line x1="${izq}" x2="${ancho - der}" y1="${y(0)}" y2="${y(0)}" stroke="currentColor" stroke-opacity=".3"/>`;
  series.forEach((s, i) => {
    const centro = izq + grupoAncho * i + grupoAncho / 2;
    const total = claves.length * barra + (claves.length - 1) * sep;
    let x = centro - total / 2;
    for (const c of claves) {
      const v = s.valores[c.clave];
      if (v !== undefined && v !== null) {
        const yy = y(v);
        out += `<rect x="${x.toFixed(1)}" y="${yy.toFixed(1)}" width="${barra.toFixed(1)}" height="${(y(0) - yy).toFixed(1)}" rx="5" fill="${c.color}"><title>${escapar(c.nombre)}: ${Math.round(v)}</title></rect>`;
        out += `<text x="${(x + barra / 2).toFixed(1)}" y="${(yy - 10).toFixed(1)}" text-anchor="middle" font-size="16">${Math.round(v)}</text>`;
      }
      x += barra + sep;
    }
    const etiqueta = `${s.proyecto.nombre} · ${mesAnio(s.proyecto.fechaFinal)}`;
    out += `<text class="etq-x" x="${centro.toFixed(1)}" y="${alto - abajo + 38}" text-anchor="middle" font-size="18">${escapar(etiqueta.length > 42 ? etiqueta.slice(0, 40) + '…' : etiqueta)}</text>`;
  });
  out += '</svg>';
  return seguro(out);
}

function leyenda(claves) {
  return html`<div class="leyenda">${claves.map((c) => html`<span><i style="background:${c.color}"></i>${c.nombre}</span>`)}</div>`;
}

module.exports = { graficaBarras, leyenda, PALETA };
