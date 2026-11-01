# Resumen para el cliente — Nexum Labs

**Fecha:** 1 de noviembre de 2026

Este documento resume, en lenguaje sencillo, los cambios que pediste en tu documento de
feedback de noviembre. **Todo lo de abajo está terminado y probado internamente, pero
todavía no está publicado en la web real**: se publicará en la próxima actualización.
Al final hay unas pocas decisiones que tomamos por defecto y que necesitamos que
confirmes, y lo que queda pendiente.

---

## ✅ Lo que está terminado

### Seguimiento y píxeles
- **Quitados los píxeles de Facebook (Meta) y TikTok** de la web.
- **Añadido Google Tag Manager** (`GTM-MHVFNRGS`). Solo se carga **después** de que el
  visitante acepte las cookies, como exige la normativa europea.

### Idiomas
- **El inglés es ahora el idioma principal**: la web se abre en inglés en
  `nexumlabs.eu`, y el español pasa a `nexumlabs.eu/es`.
- **Añadido el neerlandés (Dutch)** en `nexumlabs.eu/nl`, con todos los textos de la
  tienda traducidos. El francés sigue en `/fr`.
- Nadie es redirigido automáticamente por el idioma de su navegador: cada visitante
  elige su idioma en la entrada (la pantalla de +18), y la web lo recuerda.

### Marca y entrada
- **Nuevo logo** en toda la web y **nuevo icono** (favicon) en la pestaña del navegador.
- **Nueva pantalla de entrada (+18)**, como la de mypept: la web de fondo difuminada,
  el logo, las banderas de los cuatro idiomas y la pregunta de edad.
- El menú dice **"Certificados"** en lugar de "Análisis COA".

### Cabecera
- Como en Optima: **menú (☰) a la izquierda, logo en el centro, buscador y carrito a la
  derecha**, en móvil y en ordenador. El menú se abre desde la izquierda con todas las
  páginas, las categorías, los idiomas y la cuenta.

### Página de inicio (tu boceto)
En el orden de tu dibujo:
1. **Banner a todo lo ancho**, sin márgenes laterales, con el texto escrito de verdad (no
   dentro de la imagen), así **se traduce solo** a cada idioma. En móvil la imagen se
   recorta para que el texto nunca tape los viales. Botones **"Ver catálogo"** y **"Ver
   certificados"**.
2. **Franja de confianza** pegada al banner con sus 4 iconos: pureza >99 %, envío
   rápido, +18.000 pedidos y envío discreto con seguimiento.
3. **8 productos destacados**, en el orden que pongas en el panel (Productos → Ordenar),
   sin packs ni categorías, cada uno con su botón de compra y un botón "Ver todos".
4. **Categorías**, en el orden del panel, con un diseño de tarjetas.
5. **Certificados**: qué demuestra cada análisis (identidad, pureza, concentración) y un
   carrusel con los certificados publicados.
6. **"Únete a nuestra comunidad de Telegram"**, como el de Optima.
7. **Pie de página** con vuestro icono y un texto de presentación al estilo de Optima.

Se quitaron las secciones que no estaban en tu boceto (estadísticas, comparativa,
"por qué Nexum", pasos, packs, blog, preguntas frecuentes y el llamado final).

### Descuento por cantidad (hasta 3 unidades)
- El descuento ahora llega **solo hasta 3 unidades del mismo producto**:
  **2 unidades −10 %** y **3 unidades −15 %** ("Mejor precio"). Desde la 4.ª unidad se
  mantiene el precio de 3.
- Se muestra como en pepnova: un recuadro **"Compra más, ahorra más"** en **cada tarjeta
  de producto** (precio por unidad y % de ahorro de 2 y 3 unidades) y, en la **página
  del producto**, filas para 1, 2 y 3 unidades con el total, el precio por unidad y el
  ahorro. Al tocar una fila se elige esa cantidad.
- En el panel ya no se pueden crear descuentos por encima de 3 unidades.

### Ventas y visitas por fuente (TikTok, Instagram, Facebook, SEO)
- Nuevo apartado en el panel: **Analítica → Por fuente**. Para cada fuente muestra
  **visitas, pagos iniciados, pedidos pagados, ingresos, conversión y pedido medio**,
  y una tabla **día a día**. Se puede elegir 7, 30 o 90 días, o fechas exactas.
  Pensado para verlo desde el móvil.
- Importante: **para que Instagram y TikTok cuenten bien, hay que etiquetar los
  enlaces** (sus navegadores internos ocultan de dónde viene la visita). Te
  adjuntamos una guía con los enlaces listos para copiar (`UTM-GUIDE.md`); también
  está dentro del propio apartado.
- Los datos empiezan a contar desde el día que se publique; los pedidos anteriores
  aparecen como "sin fuente".
- Por privacidad, **las visitas se cuentan siempre de forma anónima**, pero la fuente
  de un **pedido** solo se guarda si el cliente aceptó las cookies. Los pedidos de
  quien no las acepta cuentan en los totales como "sin fuente".

---

## ❓ Decisiones que tomamos por defecto — confírmalas, por favor

1. **Envío "en el mismo día"**: lo pusimos tal cual en la franja de confianza, pero las
   preguntas frecuentes y la política de envíos dicen **24–48 h**. Hay que dejar una
   sola versión. ¿Y la cifra de **+18.000 pedidos** es exacta? (es una afirmación
   pública ante clientes).
2. **Franja de confianza en blanco** (como case-peptides). En tu boceto ponía "fondo en
   negro": se cambia en un momento si lo prefieres.
3. **Categorías sin fotos**, con tarjetas diseñadas. Si nos mandas una imagen por
   categoría, las añadimos.
4. **Telegram**: usamos el enlace `t.me/nexumlabsgroup` y cuatro ventajas parecidas a
   las de Optima. ¿Correcto?
5. **Descuento por cantidad**: lo aplicamos a **unidades del mismo producto**. Si lo que
   querías es "3 productos cualesquiera mezclados", es otro sistema y lo
   presupuestamos aparte.
6. **Texto del pie de página**: escribimos uno propio al estilo de Optima (no copiado).
   Revisa si te gusta la redacción.
7. **Panel en móvil "por fuente"**: no incluye gasto publicitario ni ROAS (necesitaría
   conectar las cuentas de anuncios de Meta y TikTok). ¿Lo necesitas?

## ⚠️ Pendiente / necesitamos de ti

- **Reseñas con estrellas**: no podemos poner reseñas o números inventados (está
  prohibido en la UE, con multas de hasta el 4 % de la facturación). Proponemos
  **reseñas reales y verificadas** de compradores. ¿Te parece bien?
- **El vídeo** que mencionabas para el pie de página, el descuento y las reseñas no nos
  llegó: lo hicimos a partir de las capturas. Si en el vídeo pedías algo distinto, lo
  ajustamos.
- **Textos legales en neerlandés**: están traducidos automáticamente y conviene que los
  revise una persona antes de publicar.
- **Política de privacidad**: hay que actualizarla (Google Tag Manager/Analytics y la
  medición de fuentes de tráfico).
- **Imagen del banner en mayor resolución** (2560 px o más) y, si la tienes, una versión
  vertical para móvil: mejoraría la nitidez en pantallas grandes.
- **Enlaces con etiquetas**: cuando se publique, cambia los enlaces de tu bio de
  Instagram, TikTok, Facebook y Telegram por los de la guía.
