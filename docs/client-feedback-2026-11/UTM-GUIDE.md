# Guía de enlaces con UTM — Nexum Labs

*Para el apartado **Analítica → Por fuente** del panel (ventas y visitas por TikTok, Instagram, Facebook, SEO…).*

## Por qué hace falta

El panel cuenta cada visita y cada venta según **de dónde vino el cliente**. Lo detecta solo cuando puede (Google, enlaces normales de Facebook o TikTok…), pero **los navegadores internos de Instagram y TikTok suelen ocultar la procedencia**. Sin etiquetas, muchas ventas de Instagram acabarían como "Directo".

La solución es añadir unas etiquetas (UTM) al final de **cada enlace que publiques**. No cambian nada para el cliente: la web se abre igual.

## Enlaces listos para copiar

| Dónde lo publicas | Enlace |
|---|---|
| Bio y stories de **Instagram** | `https://nexumlabs.eu/?utm_source=instagram&utm_medium=social` |
| Bio y vídeos de **TikTok** | `https://nexumlabs.eu/?utm_source=tiktok&utm_medium=social` |
| Publicaciones y página de **Facebook** | `https://nexumlabs.eu/?utm_source=facebook&utm_medium=social` |
| Canal de **Telegram** | `https://nexumlabs.eu/?utm_source=telegram&utm_medium=social` |
| **Newsletter / email** | `https://nexumlabs.eu/?utm_source=newsletter&utm_medium=email` |

Para enlazar un **producto concreto**, pon las etiquetas detrás de su dirección:

`https://nexumlabs.eu/products/bpc-157?utm_source=instagram&utm_medium=social`

## Anuncios de pago

Añade `utm_medium=paid` y un nombre de campaña:

`https://nexumlabs.eu/?utm_source=tiktok&utm_medium=paid&utm_campaign=black-friday`

La venta cuenta igualmente en **TikTok** (o la red que pongas en `utm_source`); el nombre de campaña queda guardado en el pedido por si queremos desglosarlo más adelante.

## Reglas

- **Siempre en minúsculas y sin espacios** (`instagram`, no `Instagram ` ni `insta gram`). Usa guiones si necesitas separar palabras: `black-friday`.
- Valores reconocidos en `utm_source`: `tiktok`, `instagram` (o `ig`), `facebook` (o `fb`), `telegram`, `google`, `newsletter`. Cualquier otro valor cuenta como "Otras webs".
- **Google no necesita etiquetas**: las visitas desde el buscador se cuentan solas como "Búsqueda orgánica (SEO)".
- Los datos empiezan el día en que se activó el informe. Los pedidos anteriores aparecen como "sin fuente registrada".
- **Privacidad:** las visitas se cuentan siempre, de forma anónima. La fuente de un **pedido** solo se guarda si el cliente **aceptó las cookies**; si no, el pedido cuenta en los totales pero aparece como "sin fuente registrada".

## Qué es cada número del panel

- **Visitas**: personas que entraron en la tienda desde esa fuente (una por entrada; recargar la página no cuenta dos veces).
- **Pagos iniciados**: pedidos creados al pulsar pagar, se completen o no.
- **Pedidos pagados** e **ingresos netos**: lo realmente cobrado, menos reembolsos.
- **Conversión**: pedidos pagados ÷ visitas. Por fuente, solo cuenta los pedidos con fuente (clientes que aceptaron las cookies), así que sale algo más baja que la real; el total de arriba sí incluye todos los pedidos.
- **Pedido medio**: ingresos netos ÷ pedidos pagados.
