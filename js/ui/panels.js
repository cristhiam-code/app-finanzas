// PANELERÍA INFORMÁTIVA: categorías y centro de ayuda.
A.cats = () => {
  const list = [...(S.cats || CATS)];
  const f = $("f");
  f.classList.remove("settings-panel", "help-panel", "report-panel");
  f.classList.add("category-panel");
  f.onclick = null;
  f.oninput = null;
  f.onsubmit = e => e.preventDefault();
  const draw = () => {
    f.innerHTML =
      `<header class="category-head"><div><span class="settings-kicker">ORGANIZACIÓN FINANCIERA</span><h2>Mis categorías</h2><p class="mu">Borrar una categoría no elimina los gastos ya registrados.</p></div><button type="button" id="x" class="settings-close" aria-label="Cerrar categorías">×</button></header>
 <div class="category-items">${list.map((c, i) => `<div class="c row" style="margin-bottom:6px"><span class="b">${esc(c)}</span><button type="button" class="s" data-del="${i}" aria-label="Eliminar categoría ${esc(c)}">Eliminar</button></div>`).join("") || '<p class="mu">Aún no tienes categorías personalizadas.</p>'}</div>
 <label for="nc">Nueva categoría</label><input id="nc" type="text" placeholder="Ej: Mascotas">
 <div class="category-actions"><button type="button" class="p" id="addc">Agregar categoría</button><button type="button" id="save-cats">Guardar cambios</button></div>`;
    openModal();
    $("x").onclick = closeForm;
    f.querySelectorAll("[data-del]").forEach(
      (b) => (b.onclick = () => { list.splice(+b.dataset.del, 1); draw(); }),
    );
    $("addc").onclick = () => {
      const t = $("nc").value.trim();
      if (!t) return;
      if (list.includes(t)) return alert("Esa categoría ya existe");
      list.push(t);
      draw();
    };
    $("save-cats").onclick = async () => {
      const sv = $("save-cats");
      sv.disabled = true;
      try { await S.db.doc("settings/cats").set({ list }); closeForm(true); }
      catch (error) { toast(error.message, "err"); }
      finally { sv.disabled = false; }
    };
  };
  draw();
};

A.help = () => {
  const f = $("f");
  f.classList.remove("settings-panel", "category-panel", "report-panel");
  f.classList.add("help-panel");
  f.onsubmit = e => e.preventDefault();
  f.onclick = null;
  f.oninput = null;
  f.innerHTML = `
    <header class="help-head"><div><span class="settings-kicker">MANUAL DE USO · NÚCLEO FINANZAS</span><h2>Centro de ayuda</h2><p>Conoce cómo registrar tus operaciones, interpretar tus indicadores y mantener información financiera consistente.</p></div><button type="button" id="x" class="settings-close" aria-label="Cerrar centro de ayuda">×</button></header>
    <div class="help-content">
      <h3>1. ¿Qué hace NÚCLEO?</h3>
      <p>NÚCLEO organiza los movimientos que registras para ofrecerte una lectura de tu actividad financiera. Separa el resultado económico —si tus actividades generan o consumen valor— del flujo de caja —cuánto dinero entra y sale durante el periodo—. Sus resultados dependen de que registres los movimientos completos, con fechas, valores y clasificaciones correctas.</p>
      <h3>2. Ingresos propios y financiación</h3>
      <p>En <strong>+ Ingreso</strong>, registra la fecha, la fuente y el valor recibido. Selecciona <strong>Ingreso propio</strong> cuando sea dinero ganado por ventas, servicios, salario u otra actividad. Selecciona <strong>Préstamo recibido</strong> cuando el dinero provenga de un crédito o préstamo.</p>
      <p>Un préstamo aumenta el efectivo disponible, pero también crea una obligación de pago. Por eso NÚCLEO lo presenta como financiación y no como ingreso propio ni ganancia. El dinero prestado no mejora tu resultado económico.</p>
      <h3>3. Ingresos registrados por valor neto o bruto</h3>
      <p>Si registras una venta por su valor bruto, puedes informar el costo asociado cuando corresponda; NÚCLEO lo considera una sola vez como costo/gasto asociado. Si registras directamente la utilidad o el valor neto que realmente te quedó, deja el campo de costo en cero. <strong>No registres un costo que ya descontaste</strong>, porque reducirías el resultado dos veces.</p>
      <h3>4. Gastos cotidianos</h3>
      <p>En <strong>+ Gasto</strong>, selecciona <strong>Gasto cotidiano</strong>, indica la fecha, el valor, la categoría y una descripción que te permita reconocer la operación. Registra aquí los consumos, compras y costos que correspondan al periodo. Usa categorías consistentes para que los informes y presupuestos sean útiles.</p>
      <h3>5. Deudas y obligaciones</h3>
      <p>En <strong>Deudas</strong>, registra cada obligación con su capital pendiente actual, no con el valor histórico original si ya has realizado abonos. Evita registrar otra vez pagos anteriores. Mantén separadas las obligaciones: cada pago debe asociarse a la deuda correcta.</p>
      <p>Una deuda representa dinero que debes. Recibir un préstamo aumenta el efectivo y la deuda; pagar capital reduce el efectivo y el saldo de la obligación. El abono a capital no es un gasto económico: es la devolución de dinero que previamente recibiste.</p>
      <h3>6. Módulo de créditos: obligaciones y préstamos por cobrar</h3>
      <p>En <strong>Créditos</strong> registra los préstamos nuevos con cronograma de cuotas. Usa <strong>Por pagar</strong> cuando recibes dinero y debes devolverlo, y <strong>Por cobrar</strong> cuando entregas dinero y esperas recuperarlo. Indica capital, contraparte, fechas, periodicidad y condiciones que realmente aparecen en el acuerdo. Revisa la simulación antes de guardar; NÚCLEO no inventa condiciones contractuales ni calcula intereses de mora por su cuenta.</p>
      <p>El módulo ofrece interés sobre saldo, interés fijo por período, cuota fija y pago único al vencimiento. Puedes registrar pagos completos, parciales o anticipados, asignarlos a cuotas y separar capital, intereses y cargos. Un abono extraordinario reduce capital y permite recalcular el plazo o el valor de las cuotas futuras. Los pagos quedan en el historial protegido y no se editan como gastos comunes.</p>
      <p>Las deudas anteriores permanecen en <strong>Deudas</strong>; los contratos nuevos se gestionan en <strong>Créditos</strong>. No registres el mismo contrato en ambos módulos. El capital desembolsado o recuperado afecta el flujo de caja, no el resultado económico; los intereses y cargos sí afectan el resultado. Las cuotas contractuales nuevas se incorporan al Plan del mes y a los informes.</p>
      <h3>7. Cómo funcionan los intereses</h3>
      <p>NÚCLEO contempla dos modalidades:</p>
      <ul>
        <li><strong>Interés porcentual:</strong> se aplica una tasa al capital pendiente. Si la tasa es mensual, la estimación mensual es capital pendiente × tasa ÷ 100. Si la tasa es anual, la estimación mensual simplificada es capital pendiente × tasa ÷ 100 ÷ 12.</li>
        <li><strong>Interés fijo:</strong> se registra un importe mensual en pesos, cuando el acuerdo establece un valor fijo y no una tasa porcentual.</li>
      </ul>
      <p>La estimación es orientativa y no reemplaza el cálculo contractual del acreedor. Puede variar por días transcurridos, fechas de corte, seguros, mora, tasas variables u otras condiciones. En cada pago, revisa el interés realmente cobrado y ajusta el valor propuesto antes de guardar.</p>
      <h3>7. Cómo registrar un pago de deuda</h3>
      <p>En <strong>+ Gasto → Pago de deuda</strong>, selecciona la obligación y registra el total efectivamente pagado. Distribuye ese total entre <strong>capital</strong>, <strong>intereses</strong> y <strong>otros cargos</strong>. La suma de las tres partes debe coincidir con el total del pago.</p>
      <p>El capital reduce el saldo de la deuda. Los intereses y cargos sí afectan el resultado económico y también representan salidas de efectivo. Si pagas únicamente intereses, el capital pendiente no disminuye. No registres el mismo pago también como gasto cotidiano.</p>
      <h3>8. Tarjetas de crédito: evita duplicar operaciones</h3>
      <p>Registra primero la obligación como <strong>Tarjeta de crédito</strong> en Deudas e indica el saldo que ya debías al comenzar a usar NÚCLEO. Después, en <strong>+ Gasto</strong>, elige <strong>Compra con tarjeta de crédito</strong>, selecciona la tarjeta, categoría, fecha y valor. La compra se registra como gasto económico y aumenta el saldo de esa tarjeta, pero no se considera salida de efectivo en ese momento. Cuando pagues la tarjeta, elige <strong>Pago de deuda o tarjeta</strong> y distribuye el total entre capital, intereses y cargos. El capital reduce la deuda y el efectivo, pero no vuelve a contarse como gasto; los intereses y cargos sí afectan el resultado económico. Registra cada compra y cada pago una sola vez. El saldo inicial debe corresponder a lo que debías antes de las nuevas compras que registrarás en NÚCLEO. Contrasta periódicamente el saldo con el extracto del emisor.</p>
      <h3>9. Cómo interpretar el Resumen</h3>
      <ul>
        <li><strong>Ingresos propios:</strong> dinero ganado; excluye préstamos recibidos.</li>
        <li><strong>Préstamos recibidos:</strong> financiación que entra, no ganancia.</li>
        <li><strong>Gastos ordinarios:</strong> consumos, compras y costos registrados como gastos.</li>
        <li><strong>Intereses y cargos:</strong> costo financiero de las obligaciones.</li>
        <li><strong>Capital pagado:</strong> devolución de principal; reduce deuda y efectivo, pero no el resultado económico.</li>
        <li><strong>Resultado económico:</strong> ingresos propios menos gastos ordinarios, intereses y cargos.</li>
        <li><strong>Flujo de caja del periodo:</strong> entradas de dinero —ingresos propios y financiación— menos salidas —gastos, capital, intereses y cargos—.</li>
      </ul>
      <p><strong>Importante:</strong> la variación del flujo de caja no equivale necesariamente al dinero que tienes hoy. Para conocer el saldo real necesitas un saldo inicial correcto y todos los movimientos de entrada y salida del periodo.</p>
      <h3>10. Presupuesto y seguimiento</h3>
      <p>Utiliza el presupuesto para establecer límites por categoría y comparar el gasto registrado con el límite que definiste. Un presupuesto es una herramienta de control: no crea movimientos ni modifica automáticamente tus ingresos, gastos o saldos. Registra las operaciones reales para que la comparación sea confiable.</p>
      <h3>11. Movimientos, periodos e informes</h3>
      <p>Revisa <strong>Movimientos</strong> para localizar operaciones y corregir registros. Verifica siempre la fecha, el tipo, la categoría y la deuda asociada antes de guardar una edición. Usa el selector de mes para consultar periodos. Los informes y archivos descargables resumen la información registrada; contrástalos con extractos bancarios, comprobantes y soportes contables.</p>
      <h3>12. Buenas prácticas y protección de datos</h3>
      <ul>
        <li>Registra cada operación una sola vez y en la categoría correcta.</li>
        <li>No mezcles préstamos con ingresos propios.</li>
        <li>Separa capital, intereses y cargos en cada pago de deuda.</li>
        <li>Usa el valor neto o bruto de forma consistente y evita descontar costos dos veces.</li>
        <li>Concilia periódicamente los movimientos con tus extractos y comprobantes.</li>
        <li>Descarga copias de seguridad desde Ajustes y guárdalas en un lugar seguro.</li>
        <li>Cierra sesión cuando uses un dispositivo compartido.</li>
      </ul>
      <h3>13. Alcance y responsabilidad de la información</h3>
      <p>NÚCLEO es una herramienta de organización y seguimiento financiero basada en los datos que introduces. No accede por sí solo a todos tus bancos o acreedores ni verifica que cada operación coincida con sus extractos. Las estimaciones de intereses y proyecciones no son liquidaciones oficiales ni asesoría financiera personalizada. La exactitud de los resultados depende de la integridad, oportunidad y clasificación de tus registros.</p>
      <p><strong>Unidad monetaria:</strong> pesos colombianos (COP), salvo que la interfaz indique otra cosa.</p>
    </div>`;
  openModal();
  $("x").onclick = closeForm;
};