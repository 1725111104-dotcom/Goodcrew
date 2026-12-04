'use strict';
// GoodCrew · servidor HTTP sin dependencias externas. Uso: node server.js
const http = require('node:http');
const { config, validarConfig } = require('./src/config');
const { crearApp } = require('./src/app');
const tareas = require('./src/services/tareas');

const faltan = validarConfig();
if (faltan.length) {
  console.error('Faltan variables de entorno: ' + faltan.join(', '));
  console.error('Copia .env.example a .env y completa los valores.');
  process.exit(1);
}

const app = crearApp();
const servidor = http.createServer((req, res) => {
  app.manejar(req, res).catch((e) => {
    console.error('[fatal]', e);
    if (!res.headersSent) res.writeHead(500).end('Error interno');
  });
});

servidor.listen(config.puerto, () => {
  console.log(`GoodCrew escuchando en ${config.appUrl} (puerto ${config.puerto})`);
  if (!config.openaiKey) console.log('Aviso: sin OPENAI_API_KEY los equipos se forman con el algoritmo de respaldo.');
  if (process.env.SCHEDULER_DISABLED !== '1') tareas.iniciar(config.minutosTareas);
});

process.on('unhandledRejection', (e) => console.error('[promesa sin manejar]', e));
