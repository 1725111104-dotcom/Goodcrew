'use strict';
// Fotos de perfil en Supabase Storage (bucket privado leído por el servidor).
const { config } = require('../config');

function url(ruta) {
  return `${config.supabaseUrl}/storage/v1/object/${config.bucketFotos}/${ruta.split('/').map(encodeURIComponent).join('/')}`;
}

const cabeceras = () => ({ apikey: config.supabaseServiceKey, Authorization: `Bearer ${config.supabaseServiceKey}` });

const storage = {
  async subir(ruta, datos, tipo) {
    const r = await fetch(url(ruta), {
      method: 'POST',
      headers: { ...cabeceras(), 'Content-Type': tipo, 'x-upsert': 'true', 'Cache-Control': '3600' },
      body: datos,
    });
    if (!r.ok) throw new Error(`No se pudo guardar la foto (${r.status}).`);
  },
  async descargar(ruta) {
    const r = await fetch(url(ruta), { headers: cabeceras() });
    if (!r.ok) return null;
    return { datos: Buffer.from(await r.arrayBuffer()), tipo: r.headers.get('content-type') || 'application/octet-stream' };
  },
  async eliminar(ruta) {
    await fetch(`${config.supabaseUrl}/storage/v1/object/${config.bucketFotos}`, {
      method: 'DELETE',
      headers: { ...cabeceras(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefixes: [ruta] }),
    }).catch(() => {});
  },
};

module.exports = { storage };
