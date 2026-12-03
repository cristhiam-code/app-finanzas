// CENTRO DE AYUDA: navegación y contenido de las funciones reales de NÚCLEO.
globalThis.HelpCenter = (() => {
  const ARTICLES = [
    {
      id: "primeros-pasos",
      label: "Primeros pasos",
      title: "Cómo empezar",
      content: `
        <p>NÚCLEO organiza tus movimientos y obligaciones en un solo espacio. Usa <strong>Resumen</strong> para ver el mes, <strong>Movimientos</strong> para revisar entradas y salidas, <strong>Deudas</strong> para obligaciones históricas y <strong>Créditos</strong> para contratos con cronograma.</p>
        <p>Puedes cambiar de mes con las flechas del período. Los meses futuros sirven como planificación. Un mes pasado puede cerrarse para proteger sus movimientos tradicionales; si necesitas corregirlo, usa <strong>Reabrir mes</strong> primero.</p>
        <p>Los valores se muestran en pesos colombianos (COP). NÚCLEO distingue el resultado del mes, el flujo de caja y los saldos de deuda: no son tres nombres del mismo indicador.</p>
      `,
    },
    {
      id: "resumen",
      label: "Resumen",
      title: "Qué muestra el Resumen",
      content: `
        <p>El Resumen separa cuatro indicadores:</p>
        <ul>
          <li><strong>Ingresos propios:</strong> ingresos netos registrados como propios. No incluye préstamos ni intereses recibidos.</li>
          <li><strong>Gastos ordinarios:</strong> gastos cotidianos del mes, sin separar el capital pagado a deudas.</li>
          <li><strong>Intereses y cargos:</strong> gastos financieros pagados y cargos registrados en movimientos de deuda o crédito.</li>
          <li><strong>Flujo de caja:</strong> todas las entradas reales menos todas las salidas reales del mes.</li>
        </ul>
        <p>El <strong>Resultado financiero del mes</strong> suma ingresos propios e intereses o cargos recibidos y resta gastos ordinarios e intereses o cargos pagados. El capital recibido o pagado no se suma ni resta como ingreso o gasto.</p>
      `,
    },
    {
      id: "movimientos",
      label: "Movimientos",
      title: "Cómo registrar ingresos y gastos",
      content: `
        <p>Usa <strong>Ingreso</strong> para registrar dinero recibido. Completa fecha, fuente y el ingreso neto recibido. Si es un ingreso propio, registra lo que realmente ganaste después de los costos del producto o servicio; no registres esos costos otra vez.</p>
        <p>Usa <strong>Gasto</strong> para registrar una salida. Puedes elegir entre <strong>Gasto cotidiano</strong> y <strong>Pago de deuda</strong>. En un gasto cotidiano indica categoría, fecha y concepto opcional.</p>
        <p>Un ingreso marcado como <strong>Préstamo recibido</strong> aumenta el flujo de caja, pero no se considera ingreso propio ni ingreso económico.</p>
      `,
    },
    {
      id: "deudas",
      label: "Deudas",
      title: "Cómo registrar deudas y pagos históricos",
      content: `
        <p>En <strong>Deudas</strong>, <strong>Agregar deuda</strong> registra el capital pendiente al comenzar a usar NÚCLEO. Indica acreedor, capital inicial, interés mensual fijo si aplica y primer vencimiento.</p>
        <p>No vuelvas a sumar pagos anteriores al capital inicial ya registrado. Si la deuda ya tiene pagos en NÚCLEO, el capital inicial queda protegido y no puede cambiar desde la edición.</p>
        <p>Para pagar una deuda, abre <strong>Gasto</strong>, selecciona <strong>Pago de deuda</strong> y distribuye el total entre <strong>capital</strong>, <strong>intereses</strong> y <strong>otros cargos</strong>. El sistema exige que los tres componentes sumen exactamente el total pagado.</p>
        <p>Un abono extraordinario a capital reduce la deuda y la caja, pero no se considera gasto ni reemplaza la cuota pactada.</p>
      `,
    },
    {
      id: "creditos",
      label: "Créditos",
      title: "Cómo usar el módulo de Créditos",
      content: `
        <p><strong>Crear crédito</strong> permite registrar una obligación por pagar o un préstamo por cobrar. Un crédito por pagar representa dinero recibido y que debes devolver. Un crédito por cobrar representa dinero entregado y que esperas recuperar.</p>
        <p>Indica contraparte, capital, fechas, plazo, periodicidad, modalidad de interés y cargos. Revisa el cronograma antes de guardar.</p>
        <p>Las modalidades disponibles son:</p>
        <ul>
          <li><strong>Interés sobre saldo:</strong> el interés cambia según el capital pendiente.</li>
          <li><strong>Interés fijo por período:</strong> el interés se mantiene fijo y el capital se reparte entre cuotas.</li>
          <li><strong>Cuota fija:</strong> mantiene una cuota similar con diferentes proporciones de capital e interés.</li>
          <li><strong>Pago único al vencimiento:</strong> paga capital e interés en una sola fecha.</li>
        </ul>
        <p>Los pagos se asignan automáticamente o manualmente. Un pago parcial deja la cuota parcial o vencida hasta completar sus componentes. Un pago anticipado puede aplicarse a una cuota futura.</p>
      `,
    },
    {
      id: "acuerdos",
      label: "Simulador de acuerdos",
      title: "Cómo preparar una propuesta",
      content: `
        <p>En <strong>Simulador de acuerdos</strong>, <strong>Nueva simulación</strong> permite comparar propuestas sin crear una deuda ni afectar los indicadores financieros.</p>
        <p>Completa nombre de la negociación, tipo de obligación, capital, modalidad, periodicidad, fechas, tasa y cargos. El sistema calcula el cronograma completo y permite guardarlo, duplicarlo, editarlo o descargarlo como PDF.</p>
        <p>Una simulación puede marcarse como borrador, propuesta enviada, aceptada o descartada. Guardarla no reemplaza una obligación real.</p>
        <p><strong>Trasladar a Créditos</strong> crea la información del crédito correspondiente solo después de confirmar la propuesta. Hasta ese momento, la simulación no suma movimientos, ingresos, gastos ni deudas.</p>
        <p>NÚCLEO no calcula ni agrega intereses de mora, cambios de tasa o recargos no incluidos en la propuesta.</p>
      `,
    },
    {
      id: "indicadores",
      label: "Indicadores",
      title: "Cómo interpretar el resultado y la caja",
      content: `
        <p><strong>Gasto contable:</strong> comprende gastos ordinarios e intereses o cargos financieros que afectan el resultado del mes.</p>
        <p><strong>Flujo de caja:</strong> representa dinero que realmente entra y sale. Incluye abonos a capital y pagos completos de deuda.</p>
        <p>Ejemplo: recibir un préstamo aumenta el flujo de caja, pero no el ingreso propio. Devolver parte del capital reduce caja y deuda, pero no es gasto. Los intereses pagados sí son gasto financiero.</p>
        <p>El ingreso propio ya se registra neto. Si registras el ingreso después de descontar los costos, no vuelvas a registrar esos costos como un gasto asociado.</p>
        <p>El resultado financiero y el flujo de caja pueden diferir. El flujo puede ser positivo mientras el resultado sea negativo, o viceversa.</p>
      `,
    },
    {
      id: "informes",
      label: "Informes y PDF",
      title: "Cómo consultar informes",
      content: `
        <p>En <strong>Movimientos</strong>, <strong>Ver reporte</strong> abre un resumen mensual en pantalla. <strong>Descargar extracto PDF</strong> genera el extracto del mes seleccionado.</p>
        <p>En <strong>Deudas</strong>, <strong>Descargar informe PDF</strong> genera un informe con saldos y trazabilidad de pagos históricos y créditos.</p>
        <p>En <strong>Simulador de acuerdos</strong>, el botón <strong>Guardar PDF</strong> exporta la propuesta seleccionada y su cronograma.</p>
        <p>El extracto mensual usa el mes consultado y los datos cargados actualmente. El informe de deudas muestra saldos y pagos; el PDF del simulador corresponde a la propuesta elegida.</p>
      `,
    },
    {
      id: "correcciones",
      label: "Editar y corregir",
      title: "Cómo corregir movimientos",
      content: `
        <p>Desde <strong>Movimientos</strong> puedes editar o eliminar ingresos, gastos y pagos históricos mientras el mes esté abierto.</p>
        <p>Al editar un pago de deuda, conserva su deuda y tipo de pago originales para no mover capital entre obligaciones. Si la deuda ya tiene pagos registrados, el capital inicial no se puede modificar.</p>
        <p>Los movimientos de crédito aparecen protegidos en Movimientos. Se gestionan desde <strong>Créditos</strong> para mantener trazabilidad.</p>
        <p>Un pago de crédito puede anularse si es el último pago activo y no contiene un abono extraordinario. Para anular varios pagos, comienza por el más reciente.</p>
        <p>Para corregir un mes cerrado, usa <strong>Reabrir mes</strong>. Después de editar o eliminar movimientos, puedes volver a cerrarlo.</p>
      `,
    },
    {
      id: "respaldo",
      label: "Copias y ajustes",
      title: "Respaldo, restauración y configuración",
      content: `
        <p>En <strong>Ajustes &gt; Datos y respaldo</strong>, <strong>Guardar copia de seguridad</strong> descarga un archivo JSON. Para restaurar, elige un archivo JSON válido; NÚCLEO verifica sus secciones y registros antes de continuar.</p>
        <p>La restauración se detiene si hay movimientos offline pendientes. Con Web Locks disponible, NÚCLEO bloquea escrituras en otras pestañas, descarga una copia actual y muestra cantidades agregadas de los datos actuales y del archivo. Revisa esa comparación y confirma para reemplazar las secciones incluidas.</p>
        <p>Las copias antiguas sin la sección de créditos conservan los créditos actuales. El resultado se muestra al terminar y queda en <strong>Historial de restauraciones</strong>, disponible en Ajustes. Ese historial se guarda en este navegador para esta cuenta y contiene solo fecha, resultado, motivo, tipo, secciones, cantidad agregada e identificador técnico; no se sincroniza entre dispositivos.</p>
        <p>Si el navegador no ofrece Web Locks, actualízalo para restaurar con seguridad. No uses la restauración como prueba de conexión.</p>
        <p>En Ajustes puedes editar el perfil, personalizar categorías, establecer presupuestos, cambiar tema y actualizar datos. <strong>Actualizar datos</strong> solicita una sincronización con Supabase.</p>
      `,
    },
  ];

  function articleHtml(article) {
    return `
      <article class="help-article" id="help-article-${article.id}" aria-labelledby="help-article-title">
        <span class="help-article-kicker">GUÍA DE NÚCLEO</span>
        <h3 id="help-article-title">${esc(article.title)}</h3>
        ${article.content}
      </article>
    `;
  }

  function open(articleId = "primeros-pasos") {
    const f = $("f");
    const selected = ARTICLES.find(article => article.id === articleId) || ARTICLES[0];

    f.classList.remove("settings-panel", "category-panel", "report-panel", "profile-panel", "restore-preview-panel", "restore-history-panel");
    f.classList.add("help-panel");
    f.dataset.dirty = "0";
    f.onsubmit = event => event.preventDefault();
    f.oninput = null;
    f.onclick = null;
    f.innerHTML = `
      <header class="help-head">
        <div><span class="settings-kicker">NÚCLEO FINANZAS</span><h2>Centro de ayuda</h2><p>Guías organizadas por pantallas y funciones reales.</p></div>
        <button type="button" id="help-close" class="settings-close" aria-label="Cerrar Centro de ayuda">×</button>
      </header>
      <div class="help-layout">
        <nav class="help-index" aria-label="Temas del Centro de ayuda">
          ${ARTICLES.map(article => `
            <button type="button" data-help-topic="${article.id}" ${article.id === selected.id ? 'class="active" aria-current="page"' : ""}>
              ${esc(article.label)}
            </button>
          `).join("")}
        </nav>
        <div class="help-content">${articleHtml(selected)}</div>
      </div>
    `;
    openModal();
    $("help-close").onclick = () => closeForm();
    f.querySelectorAll("[data-help-topic]").forEach(button => {
      button.onclick = () => open(button.dataset.helpTopic);
    });
  }

  return Object.freeze({ open, articles: ARTICLES });
})();
