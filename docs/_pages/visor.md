---
layout: default
title: Visor de códigos postales
seo_title: Mapa de códigos postales de España
subtitle: Busca un código o una dirección
excerpt: Busca por código postal o dirección en el mapa de España. Consulta áreas estimadas del consolidado simplificado y compáralas con CartoCiudad.
permalink: /visor/
show_author: false
map_embed: true
---

**Áreas estimadas, no oficiales.** El mapa utiliza el consolidado simplificado
y no muestra los recintos pendientes de asignación.
{: .callout-warning}

<p><a class="btn-solid theme-primary" href="{{ '/visor/mapa/' | relative_url }}">Abrir el mapa a toda ventana</a></p>
<iframe class="postal-map-frame" src="{{ '/visor/mapa/' | relative_url }}"
  title="Mapa interactivo de códigos postales de España" allow="geolocation" allowfullscreen></iframe>

<div class="accordion accordion-gap theme-accent my-5" markdown="1">
<details class="accordion-item" markdown="1" name="accordionVisor">
<summary class="accordion-header">Cómo utilizar el mapa y sus capas <i class="bi bi-chevron-down accordion-icon" aria-hidden="true"></i></summary>
<div class="accordion-body" markdown="1">

- Escribe un **CP de cinco dígitos** para destacar su área o una **dirección**
  para elegir entre un máximo de cinco resultados de CartoCiudad. En móvil,
  abre el buscador con **Buscar** en la barra inferior.
- Pulsa **Localizarme**, debajo del zoom, y permite el acceso a tu ubicación.
  El mapa marca tu posición y consulta CartoCiudad para cargar las áreas del
  prefijo correspondiente. Si CartoCiudad devuelve el CP 19044, verás las
  áreas 19xxx. El mapa muestra tu posición aunque no encuentre un prefijo.
- El marcador de una dirección se retira al iniciar otra búsqueda o cambiar
  el prefijo.
- El **prefijo** corresponde a los dos primeros dígitos del CP. El filtro
  muestra las áreas completas de los códigos que empiezan por esos dígitos.
- Pulsa un área para consultar su CP. **Información** explica los colores y
  las líneas del mapa.
- En **Lista de códigos postales**, escribe para filtrar los códigos del
  prefijo. Pulsa un código para ver su área o Intro para elegir el primero de
  la lista.
- El control **Capas** de Leaflet empieza plegado en móvil y desplegado en
  escritorio. Permite cambiar el fondo o activar capas como los límites
  administrativos del IGN. Ciérralo con su botón **×** para despejar el mapa
  y vuelve a abrirlo con el icono de capas.
- Ajusta **Opacidad de las áreas** para ver mejor el fondo u otras
  capas. El ajuste solo afecta al relleno de **Códigos postales estimados**.
  Baja la opacidad al 0 % para ver el fondo con solo los contornos de las
  áreas postales.
- **Empezar de nuevo** recarga el visor con la vista inicial y borra la
  búsqueda y la selección. En móvil está dentro de **Explorar**.
- En escritorio, el prefijo, la lista de códigos, **Empezar de nuevo**,
  **Copiar enlace** e **Información** están en una fila sobre el mapa.
- En móvil, la barra inferior ofrece **Buscar**, **Explorar** para el prefijo
  y la lista de códigos e **Información** para la leyenda y el alcance de
  los datos. **Copiar enlace** está bajo el control de capas. Usa la flecha
  de la atribución para desplegar los créditos del mapa.
- Las áreas estimadas y CartoCiudad están activados inicialmente. El WMS de
  **CartoCiudad** se ve a partir del nivel de zoom 11.
- **Copiar enlace** guarda en el portapapeles un enlace con el prefijo, el centro del mapa, el
  zoom y el CP seleccionado. Si el navegador no puede copiarlo, puedes
  hacerlo desde el campo del enlace. Si el mapa está centrado en tu
  ubicación, el enlace incluye sus coordenadas.
- En el mapa incrustado, la rueda desplaza la página. Usa los botones de zoom
  o abre el mapa a toda ventana para acercar con la rueda.

La vista inicial muestra el prefijo `08`. Prefijo postal y provincia son
criterios distintos: un código puede abarcar más de una provincia.
Los GeoJSON se derivan del consolidado simplificado en WGS84 (EPSG:4326),
con seis decimales. No están destinados a mediciones precisas.

</div>
</details>
<details class="accordion-item" markdown="1" name="accordionVisor">
<summary class="accordion-header">Incrustar el visor en otra página <i class="bi bi-chevron-down accordion-icon" aria-hidden="true"></i></summary>
<div class="accordion-body" markdown="1">

```html
<iframe src="https://dieghernan.github.io/codigospostales/visor/mapa/"
  title="Áreas postales estimadas de España"
  width="100%" height="650" allow="geolocation" allowfullscreen></iframe>
```

Cartografía de fondo y WMS mediante
[**Leaflet-providersESP**](https://dieghernan.github.io/leaflet-providersESP/).

</div>
</details>
</div>
