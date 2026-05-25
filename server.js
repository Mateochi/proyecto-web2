// =====================================================================
// Asesor de Inversiones y Revisor de Código - Programación Web II
// Servidor Express + Base de Datos SQLite + IA Groq, todo en un solo archivo.
// Este archivo actúa como el "backend" o "cerebro" central de la aplicación.
// =====================================================================

// Importamos dotenv para leer las variables de entorno desde el archivo .env (claves secretas)
require('dotenv').config();
// Importamos Express, que es un framework para crear servidores web en Node.js fácilmente
const express = require('express');
// Importamos el módulo path para manejar rutas de archivos de forma segura en Windows/Mac/Linux
const path = require('path');
// Importamos el módulo nativo de SQLite (incluido en las versiones recientes de Node.js)
const { DatabaseSync } = require('node:sqlite');

// Inicializamos la aplicación de Express
const app = express();
// Definimos el puerto. Si el sistema no nos da uno (process.env.PORT), usamos el 3000 por defecto.
const PORT = process.env.PORT || 3000;
// Leemos nuestras claves API desde las variables de entorno
const API_KEY = process.env.API_KEY; // Para la API financiera de Twelve Data
const GROQ_API_KEY = process.env.GROQ_API_KEY; // Para la API de Inteligencia Artificial (Groq/Llama)


// =====================================================================
// 1) BASE DE DATOS - SQLite (módulo nativo de Node)
// =====================================================================
// En Vercel (Serverless), el sistema de archivos es de solo lectura, excepto la carpeta /tmp.
// Por lo tanto, si detectamos que estamos en Vercel, usamos /tmp/data.db.
// De lo contrario (en local), usamos el archivo ./data.db normal.
const dbPath = process.env.VERCEL ? path.join('/tmp', 'data.db') : path.join(__dirname, 'data.db');
const db = new DatabaseSync(dbPath);

// Ejecutamos sentencias SQL para asegurarnos de que las tablas necesarias existen.
// Si ya existen, no hace nada ("IF NOT EXISTS").
db.exec(`
  -- Tabla para guardar el historial de las consultas financieras
  CREATE TABLE IF NOT EXISTS consultas_inversiones (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    simbolo TEXT NOT NULL,
    perfil TEXT,
    precio REAL,
    cambio_pct REAL,
    recomendacion TEXT,
    datos_completos TEXT,
    fecha TEXT DEFAULT CURRENT_TIMESTAMP
  );

  -- Tabla para guardar el historial de los análisis de código
  CREATE TABLE IF NOT EXISTS revisiones_codigo (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lenguaje TEXT,
    codigo TEXT,
    observaciones TEXT,
    fecha TEXT DEFAULT CURRENT_TIMESTAMP
  );
`);


// =====================================================================
// 2) CLIENTE DE INTELIGENCIA ARTIFICIAL - Groq
// Esta función genérica se comunica con la API de Groq usando el formato de OpenAI.
// =====================================================================
async function llamarIA(prompt, opciones = {}) {
  // Si no configuramos una llave válida, abortamos y devolvemos null
  if (!GROQ_API_KEY || GROQ_API_KEY === 'tu_groq_key_aqui') return null;

  // Preparamos el cuerpo de la petición. Elegimos el modelo "llama-3.3-70b-versatile"
  const body = {
    model: 'llama-3.3-70b-versatile',
    messages: [{ role: 'user', content: prompt }], // Le pasamos las instrucciones (prompt)
    temperature: opciones.temperature ?? 0.4,      // Qué tan "creativa" o estricta es la respuesta
    // Si la opción 'json' es true, forzamos a la IA a responder en formato JSON válido
    ...(opciones.json ? { response_format: { type: 'json_object' } } : {})
  };

  try {
    // Usamos el endpoint compatible con OpenAI de Groq
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${GROQ_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    });

    if (!res.ok) {
      console.error('[Groq] HTTP Error status:', res.status);
      return null;
    }

    // Convertimos la respuesta a JSON y extraemos el texto generado por la IA
    const data = await res.json();
    return data?.choices?.[0]?.message?.content || null;
  } catch (err) {
    console.error('[Groq] Error en conexión:', err.message);
    return null;
  }
}


// =====================================================================
// 3) MÓDULO INVERSIONES - Twelve Data + IA + sistema de reglas
// =====================================================================

// --- DATOS DE RESPALDO (MOCK) ---
// Función generadora de datos falsos por si la API Twelve Data falla o no hay llave
function datosMock(simbolo) {
  const precio = 100 + Math.random() * 100;
  const cambioPct = (Math.random() - 0.5) * 6;
  const historico = [];
  
  // Generamos un historial falso de los últimos 7 días
  for (let i = 0; i < 7; i++) {
    const fecha = new Date();
    fecha.setDate(fecha.getDate() - i);
    const base = precio + (Math.random() - 0.5) * 10;
    historico.push({
      fecha: fecha.toISOString().slice(0, 10),
      apertura: +(base - 1).toFixed(2),
      cierre: +base.toFixed(2),
      maximo: +(base + 2).toFixed(2),
      minimo: +(base - 2).toFixed(2)
    });
  }
  return { nombre: simbolo, simbolo, precio: +precio.toFixed(2),
           cambioPct: +cambioPct.toFixed(2), historico, fuente: 'mock' };
}

// --- CONSULTA REAL A LA API FINANCIERA ---
async function consultarTwelveData(simbolo) {
  if (!API_KEY || API_KEY === 'tu_api_key_aqui') return null;
  try {
    // 1. Obtenemos el precio actual y el nombre completo de la empresa (ej: Apple Inc.)
    const quoteRes = await fetch(`https://api.twelvedata.com/quote?symbol=${simbolo}&apikey=${API_KEY}`);
    const quote = await quoteRes.json();
    if (quote.status === 'error' || !quote.symbol) return null;

    // 2. Obtenemos el histórico de precios (series de tiempo) de la última semana
    const seriesRes = await fetch(`https://api.twelvedata.com/time_series?symbol=${simbolo}&interval=1day&outputsize=7&apikey=${API_KEY}`);
    const series = await seriesRes.json();
    if (series.status === 'error' || !series.values) return null;

    // Retornamos un objeto ordenado y limpio con todo lo necesario
    return {
      nombre: quote.name || simbolo,
      simbolo: quote.symbol,
      precio: parseFloat(quote.close),
      cambioPct: parseFloat(quote.percent_change),
      historico: series.values.map(v => ({
        fecha: v.datetime,
        apertura: parseFloat(v.open),
        cierre: parseFloat(v.close),
        maximo: parseFloat(v.high),
        minimo: parseFloat(v.low)
      })),
      fuente: 'twelvedata'
    };
  } catch (err) {
    console.error('Error al conectar con Twelve Data:', err.message);
    return null;
  }
}

// --- RECOMENDACIÓN VÍA INTELIGENCIA ARTIFICIAL ---
async function generarRecomendacionIA(datos, perfil) {
  // Preparamos un string resumen del historial para pasárselo a la IA
  const historicoStr = datos.historico.slice(0, 5)
    .map(h => `${h.fecha}: apertura ${h.apertura}, cierre ${h.cierre}`)
    .join(' | ');

  // Creamos el "Prompt", las instrucciones detalladas que le damos a Llama 3
  const prompt = `Eres un asesor financiero educativo. Analiza estos datos y entrega una recomendacion orientativa breve.

Datos:
- Activo: ${datos.nombre} (${datos.simbolo})
- Precio actual: $${datos.precio}
- Cambio del dia: ${datos.cambioPct}%
- Historico reciente: ${historicoStr}
- Perfil del inversionista: ${perfil}

Instrucciones:
- Responde en español, en 2 o 3 oraciones, en texto plano (sin markdown ni listas).
- Empieza con la conclusion (favorable / neutro / desfavorable) y luego justifica.
- Recuerda que es una recomendacion orientativa, no asesoria profesional.`;

  // Hacemos la llamada con una temperatura moderada (0.4)
  const respuesta = await llamarIA(prompt, { temperature: 0.4 });
  return respuesta ? respuesta.trim() : null;
}

// --- RECOMENDACIÓN VÍA REGLAS LOCALES (RESPALDO) ---
// Se ejecuta solo si la Inteligencia Artificial falla
function generarRecomendacion(cambioPct, perfil) {
  let tendencia;
  if (cambioPct > 2) tendencia = 'alcista';
  else if (cambioPct < -2) tendencia = 'bajista';
  else tendencia = 'estable';

  // Un "diccionario" de respuestas prefabricadas basado en la tendencia y el perfil de riesgo
  const matriz = {
    conservador: {
      alcista: 'Tendencia alcista detectada, pero como perfil conservador conviene esperar confirmación antes de entrar.',
      estable: 'Comportamiento estable y predecible, adecuado para un perfil conservador.',
      bajista: 'Tendencia bajista clara. No recomendado para tu perfil conservador en este momento.'
    },
    moderado: {
      alcista: 'Tendencia alcista con momentum positivo. Es una oportunidad equilibrada acorde a tu perfil moderado.',
      estable: 'Sin señales claras de mercado. Mantener observación y esperar una mejor oportunidad de entrada.',
      bajista: 'Tendencia bajista, precaución recomendada. Evalúa los fundamentales antes de cualquier decisión.'
    },
    agresivo: {
      alcista: 'Tendencia alcista fuerte. Oportunidad acorde a tu perfil de alto riesgo, considera tomar posición.',
      estable: 'Sin movimientos relevantes. Para un perfil agresivo conviene buscar oportunidades con más volatilidad.',
      bajista: 'Tendencia bajista pronunciada, posible entrada a precio bajo si aceptas el riesgo.'
    }
  };
  return matriz[perfil][tendencia];
}


// =====================================================================
// 4) MÓDULO REVISOR DE CÓDIGO - IA + analizador basado en reglas
// =====================================================================

// --- REVISIÓN VÍA INTELIGENCIA ARTIFICIAL ---
async function analizarCodigoIA(lenguaje, codigo) {
  // Le pedimos explícitamente a la IA que nos responda con un JSON válido
  const prompt = `Eres un revisor de codigo educativo. Analiza este fragmento de ${lenguaje} y entrega observaciones organizadas en cuatro categorias.

Responde EXCLUSIVAMENTE con un objeto JSON con esta estructura exacta:
{
  "estructura_general": ["observacion 1"],
  "claridad_nombres": ["observacion 1"],
  "posibles_errores": ["observacion 1"],
  "sugerencias_mejora": ["observacion 1"]
}

Reglas:
- Cada categoria debe tener entre 1 y 5 observaciones cortas y concretas, en español.
- Si no encuentras nada negativo en una categoria, escribe ["No se detectaron problemas en esta categoria."].
- No incluyas markdown ni texto fuera del JSON.

Codigo a revisar:
\`\`\`${lenguaje}
${codigo}
\`\`\``;

  // Temperatura muy baja (0.2) porque queremos análisis técnicos precisos y sin rodeos
  const respuesta = await llamarIA(prompt, { temperature: 0.2, json: true });
  if (!respuesta) return null;
  
  try {
    const obj = JSON.parse(respuesta); // Convertimos el string a objeto JavaScript
    // Verificamos que el objeto retornado tenga exactamente los arreglos prometidos
    const claves = ['estructura_general', 'claridad_nombres', 'posibles_errores', 'sugerencias_mejora'];
    for (const k of claves) if (!Array.isArray(obj[k])) return null;
    return obj;
  } catch {
    // Si la IA respondió algo que no es JSON, capturamos el error y devolvemos null
    return null;
  }
}

// --- REVISIÓN VÍA EXPRESIONES REGULARES (RESPALDO) ---
// Este sistema se usa como plan B por si la API de IA colapsa. Usa técnicas clásicas de "linting".
function analizarCodigo(lenguaje, codigo) {
  const lineas = codigo.split('\n'); // Separamos el código línea por línea
  
  // Inicializamos nuestro objeto de respuesta
  const obs = {
    estructura_general: [`El fragmento tiene ${lineas.length} linea(s).`],
    claridad_nombres: [],
    posibles_errores: [],
    sugerencias_mejora: []
  };

  // 1. Verificamos si mezcla tabs y espacios para indentar (mala práctica general)
  let usaTabs = false, usaEspacios = false;
  for (const l of lineas) {
    if (/^\t/.test(l)) usaTabs = true;
    if (/^ /.test(l)) usaEspacios = true;
  }
  if (usaTabs && usaEspacios) obs.estructura_general.push('Indentación inconsistente: mezcla tabs y espacios.');

  // 2. Buscamos líneas exageradamente largas (difíciles de leer)
  const largas = lineas.filter(l => l.length > 100).length;
  if (largas > 0) obs.estructura_general.push(`${largas} linea(s) con más de 100 caracteres.`);

  // 3. Verificamos el uso de nombres de variables demasiado cortos (ej: let x, var a)
  const decls = codigo.match(/(?:let|const|var|int|float|string)\s+([a-zA-Z_$][\w$]*)/g) || [];
  const cortas = decls.map(d => d.split(/\s+/)[1]).filter(n => n.length === 1 && !'ijk'.includes(n));
  if (cortas.length > 0) obs.claridad_nombres.push(`Variables de una sola letra detectadas: ${[...new Set(cortas)].join(', ')}.`);

  // 4. Verificamos si la persona se molestó en escribir comentarios
  const tieneComentarios = /\/\/|\/\*|^\s*#|<!--/m.test(codigo);
  obs.claridad_nombres.push(tieneComentarios ? 'Se detectaron comentarios explicativos.' : 'No se detectaron comentarios. Intenta documentar más.');

  // 5. Análisis de Errores Específicos por Lenguaje
  if (lenguaje === 'javascript') {
    // Buscar si usan el obsoleto "var" en vez de const/let
    if (/\bvar\s+/.test(codigo)) obs.posibles_errores.push('Uso de "var". Prefiere "let" o "const" en código moderno.');
    // Buscar si usan == en vez del comparador estricto ===
    if (codigo.match(/[^=!<>]==(?!=)/g)) obs.posibles_errores.push('Uso de "==" detectado. Prefiere "===" para comparaciones más seguras.');
    // Contar las llaves que abren { y cierran } para ver si olvidaron alguna
    const aLl = (codigo.match(/{/g) || []).length, cLl = (codigo.match(/}/g) || []).length;
    if (aLl !== cLl) obs.posibles_errores.push(`Posible error: Llaves desbalanceadas (${aLl} abiertas vs ${cLl} cerradas).`);
  }
  if (lenguaje === 'python' && /^\s*print\s+[^(]/m.test(codigo)) {
    obs.posibles_errores.push('Uso de "print" sin paréntesis detectado (esto es estilo Python 2, usa Python 3).');
  }
  if (lenguaje === 'css') {
    // Buscar propiedades CSS a las que les falta el punto y coma final
    let faltantes = 0;
    for (const l of lineas) {
      const t = l.trim();
      if (/^[a-zA-Z\-]+\s*:/.test(t) && !t.endsWith(';') && !t.endsWith('{') && !t.endsWith(',')) faltantes++;
    }
    if (faltantes > 0) obs.posibles_errores.push(`${faltantes} declaración(es) CSS posiblemente sin punto y coma al final.`);
  }
  
  // Mensajes de relleno positivos si no hay errores
  if (obs.posibles_errores.length === 0) obs.posibles_errores.push('No se detectaron errores sintácticos evidentes.');
  if (!tieneComentarios) obs.sugerencias_mejora.push('Considera agregar comentarios para describir bloques lógicos importantes.');
  if (lineas.length > 200) obs.sugerencias_mejora.push('El archivo es muy extenso. Considera dividirlo en módulos más pequeños.');
  if (obs.sugerencias_mejora.length === 0) obs.sugerencias_mejora.push('El código se ve limpio, sigue así.');

  return obs; // Retornamos el objeto estructurado
}


// =====================================================================
// 5) APLICACIÓN EXPRESS - Configuración de Middlewares y Endpoints (Rutas)
// =====================================================================

// Middleware: Permite que el servidor pueda entender y parsear cuerpos JSON en las peticiones
app.use(express.json({ limit: '1mb' }));

// Middleware: Sirve automáticamente todos los archivos estáticos (HTML, CSS, JS)
// que estén dentro de la carpeta 'public'. Si alguien pide localhost:3000/index.html, lo sirve sin tener que programar una ruta.
app.use(express.static(path.join(__dirname, 'public')));


// ----- Endpoint Principal (GET): Consulta de un activo financiero -----
app.get('/api/inversiones/:simbolo', async (req, res) => {
  // Extraemos el símbolo de la URL y lo limpiamos
  const simbolo = (req.params.simbolo || '').toUpperCase().trim();
  // Extraemos el perfil de la "Query String" (ej: ?perfil=agresivo)
  const perfil = (req.query.perfil || 'moderado').toLowerCase();

  // Validaciones de seguridad para evitar inyecciones en la base de datos
  if (!simbolo || !/^[A-Z0-9.]{1,15}$/.test(simbolo))
    return res.status(400).json({ error: 'Símbolo inválido. Use solo letras y números.' });
  if (!['conservador', 'moderado', 'agresivo'].includes(perfil))
    return res.status(400).json({ error: 'Perfil inválido.' });

  // 1. Obtener Datos: Intentamos Twelve Data, si falla usamos los Mock (Falsos)
  let datos = await consultarTwelveData(simbolo);
  if (!datos) datos = datosMock(simbolo);

  // 2. Generar Recomendación: Intentamos con Inteligencia Artificial, si falla usamos reglas lógicas
  let recomendacion = await generarRecomendacionIA(datos, perfil);
  let fuenteRec = 'ia';
  if (!recomendacion) {
    recomendacion = generarRecomendacion(datos.cambioPct, perfil);
    fuenteRec = 'reglas';
  }

  // 3. Persistencia: Guardar toda esta consulta en la base de datos local SQLite
  const stmt = db.prepare(`INSERT INTO consultas_inversiones
    (simbolo, perfil, precio, cambio_pct, recomendacion, datos_completos)
    VALUES (?, ?, ?, ?, ?, ?)`); // Los '?' evitan Inyección SQL al parametrizar los datos
    
  // Ejecutamos el insert y guardamos los datos
  const info = stmt.run(simbolo, perfil, datos.precio, datos.cambioPct,
                        recomendacion, JSON.stringify(datos));

  // Devolvemos el resultado estructurado hacia el frontend (incluyendo el ID de la base de datos)
  res.json({ id: info.lastInsertRowid, ...datos, perfil, recomendacion,
             fuente_recomendacion: fuenteRec });
});


// ----- Endpoint Principal (POST): Revisar Código Fuente ----------------
app.post('/api/codigo/revisar', async (req, res) => {
  // Recibimos el cuerpo (body) de la petición POST enviada por la web
  const { lenguaje, codigo } = req.body || {};
  
  if (!codigo || typeof codigo !== 'string' || codigo.trim().length < 5)
    return res.status(400).json({ error: 'El código debe tener al menos 5 caracteres.' });

  const lang = (lenguaje || 'otro').toLowerCase();

  // 1. Análisis: Intentamos enviar el código a la IA, si falla usamos nuestro sistema RegExp interno
  let observaciones = await analizarCodigoIA(lang, codigo);
  let fuenteAna = 'ia';
  if (!observaciones) {
    observaciones = analizarCodigo(lang, codigo);
    fuenteAna = 'reglas';
  }

  // 2. Persistencia: Guardar el código y sus resultados en la base de datos
  const stmt = db.prepare(`INSERT INTO revisiones_codigo (lenguaje, codigo, observaciones)
                           VALUES (?, ?, ?)`);
  const info = stmt.run(lang, codigo, JSON.stringify(observaciones));

  // Devolvemos el veredicto al frontend
  res.json({ id: info.lastInsertRowid, lenguaje: lang, observaciones,
             fuente_analisis: fuenteAna });
});


// ----- Endpoints Secundarios: Lectura del Historial de la Base de Datos -----

// Endpoint para traer las últimas 100 consultas de inversiones
app.get('/api/historial/inversiones', (req, res) => {
  // Ejecutamos una sentencia SELECT
  res.json(db.prepare(`SELECT id, simbolo, perfil, precio, cambio_pct, recomendacion, fecha
                       FROM consultas_inversiones ORDER BY id DESC LIMIT 100`).all());
});

// Endpoint para traer las últimas 100 revisiones de código
app.get('/api/historial/codigo', (req, res) => {
  // Usamos substr para devolver solo un pedacito (80 letras) del código y no saturar la red
  res.json(db.prepare(`SELECT id, lenguaje, fecha, substr(codigo, 1, 80) AS fragmento
                       FROM revisiones_codigo ORDER BY id DESC LIMIT 100`).all());
});

// Endpoint para obtener los detalles completos de una ÚNICA inversión usando su ID
app.get('/api/historial/inversiones/:id', (req, res) => {
  const f = db.prepare(`SELECT * FROM consultas_inversiones WHERE id = ?`).get(req.params.id);
  if (!f) return res.status(404).json({ error: 'Registro no encontrado' });
  
  // La columna 'datos_completos' está en formato texto (stringified), intentamos convertirla a Objeto JS real
  if (f.datos_completos) try { f.datos_completos = JSON.parse(f.datos_completos); } catch {}
  res.json(f);
});

// Endpoint para obtener los detalles completos de una ÚNICA revisión de código usando su ID
app.get('/api/historial/codigo/:id', (req, res) => {
  const f = db.prepare(`SELECT * FROM revisiones_codigo WHERE id = ?`).get(req.params.id);
  if (!f) return res.status(404).json({ error: 'Registro no encontrado' });
  
  if (f.observaciones) try { f.observaciones = JSON.parse(f.observaciones); } catch {}
  res.json(f);
});


// =====================================================================
// 6) MANEJO DE ERRORES GLOBALES Y ARRANQUE DEL SERVIDOR
// =====================================================================

// Si alguna ruta anterior lanza un error no controlado, este middleware ("atrapador") se ejecuta
// evitando que el servidor se caiga/crashee (Crash).
app.use((err, req, res, next) => {
  console.error('[ERROR CRITICO]', err); // Lo imprimimos en la consola del servidor
  res.status(500).json({ error: 'Error interno del servidor' }); // Respondemos amablemente al usuario
});

// Finalmente, encendemos el servidor en el puerto indicado y nos quedamos "escuchando" peticiones.
if (process.env.VERCEL) {
  // En Vercel (entorno Serverless), no usamos app.listen, sino que exportamos la app
  module.exports = app;
} else {
  // En tu computadora local sí necesitamos app.listen
  app.listen(PORT, () => {
    console.log(`🚀 Servidor corriendo exitosamente en http://localhost:${PORT}`);
  });
}
