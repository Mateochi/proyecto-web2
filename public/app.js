// =====================================================================
// Lógica principal del frontend - Todas las funcionalidades de las páginas 
// están agrupadas en este archivo para simplificar el proyecto.
// Cada bloque verifica si existe el elemento en el DOM antes de ejecutarse,
// así evitamos errores en páginas que no tienen ese formulario.
// =====================================================================

// ----- Función Auxiliar (Helper): Escapar HTML -----------------------
// Esta función es vital para prevenir ataques XSS (Cross-Site Scripting).
// Convierte caracteres especiales (<, >, &) en sus equivalentes HTML.
// Así, si un usuario ingresa código malicioso, se mostrará como texto
// y no se ejecutará en el navegador de otros usuarios.
function escapar(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}


// =====================================================================
// 1) LÓGICA DE LA PÁGINA "ASESOR DE INVERSIONES"
// =====================================================================
// Buscamos el formulario de inversiones. Si no estamos en esa página, 
// formInv será null y este bloque se ignorará por completo.
const formInv = document.getElementById('form-inversion');
if (formInv) {
  // Referencias a los contenedores donde mostraremos mensajes o resultados
  const mensajeEl = document.getElementById('mensaje');
  const resultadoEl = document.getElementById('resultado');

  // Interceptamos el evento 'submit' del formulario al dar click en buscar
  formInv.addEventListener('submit', async (e) => {
    e.preventDefault(); // Evitamos que la página se recargue (comportamiento por defecto)

    // Obtenemos y limpiamos los valores ingresados por el usuario
    const simbolo = document.getElementById('simbolo').value.trim().toUpperCase();
    const perfil = document.getElementById('perfil').value;

    // Validación básica en el cliente: el símbolo no puede estar vacío y 
    // solo debe contener letras, números y puntos (como en AAPL o BRK.A).
    if (!simbolo || !/^[A-Z0-9.]+$/.test(simbolo)) {
      mensajeEl.innerHTML = '<div class="mensaje error">El símbolo solo puede contener letras y números.</div>';
      return;
    }

    // Mostramos un mensaje de carga mientras esperamos la respuesta del servidor
    mensajeEl.innerHTML = '<div class="mensaje cargando">Consultando datos...</div>';
    resultadoEl.classList.add('hidden'); // Ocultamos la caja de resultados previa

    try {
      // Hacemos la petición GET a nuestra API en el backend (Node.js)
      // encodeURIComponent previene errores si el símbolo tuviese caracteres raros
      const res = await fetch(`/api/inversiones/${encodeURIComponent(simbolo)}?perfil=${perfil}`);
      const d = await res.json(); // Convertimos la respuesta a formato JSON
      
      // Si el servidor respondió con un error (ej. status 400 o 500) lanzamos una excepción
      if (!res.ok) throw new Error(d.error || 'Error al consultar');

      // -----------------------------------------------------------
      // Pintar resultados en el DOM (Actualizamos el HTML con los datos)
      // -----------------------------------------------------------
      document.getElementById('res-titulo').textContent = `${d.nombre} (${d.simbolo})`;
      document.getElementById('res-precio').textContent = `$${Number(d.precio).toFixed(2)}`;

      // Coloreamos el porcentaje de cambio en verde (+) o rojo (-)
      const cambioEl = document.getElementById('res-cambio');
      const cambio = Number(d.cambioPct);
      cambioEl.textContent = `${cambio >= 0 ? '+' : ''}${cambio.toFixed(2)}%`;
      cambioEl.className = 'valor ' + (cambio >= 0 ? 'positivo' : 'negativo');

      // Indicamos si los datos vienen de la API real (Twelve Data) o son generados de prueba (mock)
      document.getElementById('res-fuente').textContent =
        d.fuente === 'mock' ? 'Datos de ejemplo (mock)' : 'Twelve Data';

      // Llenamos la tabla del historial de los últimos días
      const tbody = document.getElementById('res-historico');
      tbody.innerHTML = '';
      d.historico.forEach(row => {
        const tr = document.createElement('tr');
        tr.innerHTML = `<td>${row.fecha}</td><td>${Number(row.apertura).toFixed(2)}</td>
                        <td>${Number(row.cierre).toFixed(2)}</td><td>${Number(row.maximo).toFixed(2)}</td>
                        <td>${Number(row.minimo).toFixed(2)}</td>`;
        tbody.appendChild(tr);
      });

      // Mostramos la recomendación generada
      document.getElementById('res-recomendacion').textContent = d.recomendacion;
      const fuenteRec = document.getElementById('res-fuente-rec');
      
      // Indicamos si la IA (Groq) escribió el texto o si se usó el sistema local de respaldo
      if (fuenteRec) fuenteRec.textContent =
        d.fuente_recomendacion === 'ia' ? 'Generada por IA (Groq)' : 'Generada por reglas locales';

      // Ocultamos el mensaje de carga y mostramos la tarjeta de resultados completa
      resultadoEl.classList.remove('hidden');
      mensajeEl.innerHTML = '';
    } catch (err) {
      // En caso de error de red o de la API, mostramos el mensaje rojo al usuario
      mensajeEl.innerHTML = `<div class="mensaje error">${err.message}</div>`;
    }
  });
}


// =====================================================================
// 2) LÓGICA DE LA PÁGINA "REVISOR DE CÓDIGO"
// =====================================================================
const formCod = document.getElementById('form-codigo');
if (formCod) {
  const mensajeEl = document.getElementById('mensaje');
  const resultadoEl = document.getElementById('resultado');

  formCod.addEventListener('submit', async (e) => {
    e.preventDefault();
    
    // Obtenemos el lenguaje seleccionado y el texto del código ingresado en el textarea
    const lenguaje = document.getElementById('lenguaje').value;
    const codigo = document.getElementById('codigo').value;

    // Validación básica: requerimos al menos 5 caracteres para que valga la pena analizarlo
    if (!codigo || codigo.trim().length < 5) {
      mensajeEl.innerHTML = '<div class="mensaje error">El código debe tener al menos 5 caracteres.</div>';
      return;
    }

    mensajeEl.innerHTML = '<div class="mensaje cargando">Analizando el código...</div>';
    resultadoEl.classList.add('hidden');

    try {
      // Hacemos una petición POST enviando el código y lenguaje en el cuerpo (body) en formato JSON
      const res = await fetch('/api/codigo/revisar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lenguaje, codigo })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error al revisar');

      // La API nos devuelve un objeto "observaciones" con 4 arreglos (arrays)
      const obs = data.observaciones;
      
      // Función interna para iterar sobre un array e insertar <li> dentro de la lista <ul>
      const llenar = (id, items) => {
        const ul = document.getElementById(id);
        ul.innerHTML = '';
        items.forEach(t => {
          const li = document.createElement('li');
          li.textContent = t;
          ul.appendChild(li);
        });
      };
      
      // Llenamos las 4 categorías de revisión en sus respectivas listas HTML
      llenar('bloque-estructura', obs.estructura_general);
      llenar('bloque-claridad', obs.claridad_nombres);
      llenar('bloque-errores', obs.posibles_errores);
      llenar('bloque-sugerencias', obs.sugerencias_mejora);

      // Indicamos si la revisión la hizo la Inteligencia Artificial o el sistema de respaldo local (regex)
      const fuenteEl = document.getElementById('res-fuente-analisis');
      if (fuenteEl) fuenteEl.textContent =
        data.fuente_analisis === 'ia' ? 'Análisis generado por IA (Groq)' : 'Análisis generado por reglas locales (regex)';

      // Mostramos los resultados en la página
      resultadoEl.classList.remove('hidden');
      mensajeEl.innerHTML = '';
    } catch (err) {
      mensajeEl.innerHTML = `<div class="mensaje error">${err.message}</div>`;
    }
  });
}


// =====================================================================
// 3) LÓGICA DE LA PÁGINA "HISTORIAL"
// =====================================================================
// Buscamos los botones de las pestañas (tabs)
const tabBtns = document.querySelectorAll('.tab');
if (tabBtns.length > 0 && document.getElementById('modal-bg')) {
  // Referencias a las secciones de la página de historial
  const tabInv = document.getElementById('tab-inversiones');
  const tabCod = document.getElementById('tab-codigo');
  
  // Referencias a los elementos de la ventana emergente (modal)
  const modalBg = document.getElementById('modal-bg');
  const modalTitulo = document.getElementById('modal-titulo');
  const modalBody = document.getElementById('modal-body');

  // -----------------------------------------------------------
  // Gestión de cambio de pestañas (Inversiones vs Código)
  // -----------------------------------------------------------
  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      // Quitamos la clase 'active' de todas y la agregamos a la pestaña clicada
      tabBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      
      // Mostramos u ocultamos las tablas dependiendo del botón presionado
      tabInv.style.display = btn.dataset.tab === 'inversiones' ? '' : 'none';
      tabCod.style.display = btn.dataset.tab === 'codigo' ? '' : 'none';
    });
  });

  // -----------------------------------------------------------
  // Eventos para cerrar la ventana emergente (modal)
  // -----------------------------------------------------------
  // Cerrar al pulsar el boton X
  document.getElementById('modal-close').addEventListener('click', () => modalBg.classList.remove('show'));
  // Cerrar al hacer clic por fuera del recuadro blanco
  modalBg.addEventListener('click', (e) => { if (e.target === modalBg) modalBg.classList.remove('show'); });

  // -----------------------------------------------------------
  // Carga inicial: Tabla de Historial de Inversiones
  // -----------------------------------------------------------
  // Llamamos al endpoint GET que retorna los ultimos 100 registros
  fetch('/api/historial/inversiones').then(r => r.json()).then(filas => {
    const tbody = document.getElementById('tabla-inversiones');
    // Si la base de datos está vacía, mostramos "Sin registros"
    if (filas.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:#718096;">Sin registros</td></tr>';
      return;
    }
    // Llenamos la tabla fila por fila
    filas.forEach(f => {
      const tr = document.createElement('tr');
      // Importante: usamos escapar() en todos los datos tipo string para evitar inyecciones HTML
      tr.innerHTML = `<td>${f.id}</td><td>${f.fecha}</td><td>${escapar(f.simbolo)}</td>
                      <td>${escapar(f.perfil || '')}</td><td>$${Number(f.precio || 0).toFixed(2)}</td>
                      <td>${Number(f.cambio_pct || 0).toFixed(2)}%</td>
                      <td><button class="btn-secondary" data-id="${f.id}" data-tipo="inv">Ver</button></td>`;
      tbody.appendChild(tr);
    });
    // Agregamos eventos a todos los botones "Ver" que acabamos de crear en la tabla
    tbody.querySelectorAll('button').forEach(b => b.addEventListener('click', () => verDetalle('inv', b.dataset.id)));
  });

  // -----------------------------------------------------------
  // Carga inicial: Tabla de Historial de Código
  // -----------------------------------------------------------
  fetch('/api/historial/codigo').then(r => r.json()).then(filas => {
    const tbody = document.getElementById('tabla-codigo');
    if (filas.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:#718096;">Sin registros</td></tr>';
      return;
    }
    filas.forEach(f => {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${f.id}</td><td>${f.fecha}</td><td>${escapar(f.lenguaje || '')}</td>
                      <td><code>${escapar(f.fragmento || '')}...</code></td>
                      <td><button class="btn-secondary" data-id="${f.id}" data-tipo="cod">Ver</button></td>`;
      tbody.appendChild(tr);
    });
    tbody.querySelectorAll('button').forEach(b => b.addEventListener('click', () => verDetalle('cod', b.dataset.id)));
  });

  // -----------------------------------------------------------
  // Función principal: Mostrar detalles completos en la ventana modal
  // -----------------------------------------------------------
  // Esta función hace fetch para obtener un ID especifico de la DB
  async function verDetalle(tipo, id) {
    // Determinamos la URL de la API correcta según si es de inversiones o de código
    const url = tipo === 'inv' ? `/api/historial/inversiones/${id}` : `/api/historial/codigo/${id}`;
    try {
      const res = await fetch(url);
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'No encontrado');

      // ---------------------------
      // Si es un detalle de Inversión
      // ---------------------------
      if (tipo === 'inv') {
        modalTitulo.textContent = `Consulta #${d.id} - ${d.simbolo}`;
        let historico = '';
        
        // Si la base de datos guardo el objeto JSON completo con los datos historicos:
        if (d.datos_completos?.historico) {
          historico = '<table><thead><tr><th>Fecha</th><th>Apertura</th><th>Cierre</th><th>Max</th><th>Min</th></tr></thead><tbody>';
          d.datos_completos.historico.forEach(h => {
            historico += `<tr><td>${escapar(h.fecha)}</td><td>${Number(h.apertura).toFixed(2)}</td>
                          <td>${Number(h.cierre).toFixed(2)}</td><td>${Number(h.maximo).toFixed(2)}</td>
                          <td>${Number(h.minimo).toFixed(2)}</td></tr>`;
          });
          historico += '</tbody></table>';
        }
        
        // Inyectamos todo el HTML estructurado en el cuerpo del modal
        modalBody.innerHTML = `
          <p><strong>Símbolo:</strong> ${escapar(d.simbolo)}</p>
          <p><strong>Perfil:</strong> ${escapar(d.perfil || '')}</p>
          <p><strong>Precio:</strong> $${Number(d.precio || 0).toFixed(2)}</p>
          <p><strong>Cambio:</strong> ${Number(d.cambio_pct || 0).toFixed(2)}%</p>
          <p><strong>Fecha:</strong> ${escapar(d.fecha)}</p>
          <div class="recomendacion"><strong>Recomendación:</strong><p>${escapar(d.recomendacion)}</p></div>
          <h4 style="margin: 1rem 0 0.5rem;">Histórico</h4>${historico}`;
          
      } 
      // -----------------------------------
      // Si es un detalle de Revisión de Código
      // -----------------------------------
      else {
        modalTitulo.textContent = `Revisión #${d.id} - ${d.lenguaje}`;
        const obs = d.observaciones || {};
        const titulos = {
          estructura_general: '1. Estructura general',
          claridad_nombres: '2. Claridad y nombres',
          posibles_errores: '3. Posibles errores',
          sugerencias_mejora: '4. Sugerencias de mejora'
        };
        
        // Iteramos sobre las 4 categorías para construir las listas HTML
        let bloques = '<div class="bloques-revision">';
        for (const k of Object.keys(titulos)) {
          const items = (obs[k] || []).map(t => `<li>${escapar(t)}</li>`).join('');
          bloques += `<div class="bloque-rev"><h4>${titulos[k]}</h4><ul>${items}</ul></div>`;
        }
        bloques += '</div>';
        
        // Inyectamos el resultado en el modal
        modalBody.innerHTML = `
          <p><strong>Lenguaje:</strong> ${escapar(d.lenguaje)}</p>
          <p><strong>Fecha:</strong> ${escapar(d.fecha)}</p>
          <h4 style="margin: 1rem 0 0.5rem;">Código analizado</h4>
          <pre>${escapar(d.codigo)}</pre>
          <h4 style="margin: 1rem 0 0.5rem;">Observaciones</h4>${bloques}`;
      }
      
      // Finalmente, mostramos el modal agregando la clase 'show' al fondo gris opaco
      modalBg.classList.add('show');
    } catch (err) {
      alert('Error: ' + err.message);
    }
  }
}
