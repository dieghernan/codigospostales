---
layout: default
title: Mapa de códigos postales de España
subtitle: Busca un código postal o una dirección y explora las áreas estimadas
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

<details class="viewer-help" markdown="1">
<summary>Cómo utilizar el mapa y sus capas</summary>

- Escribe un **CP de cinco dígitos** o una **dirección** en el buscador del mapa. Un CP destaca su área; una dirección muestra hasta cinco resultados de CartoCiudad para elegir. En móvil, el buscador se abre con **Buscar** en la barra inferior.
- Pulsa **Localizarme**, debajo del zoom, y permite el acceso a tu ubicación. El mapa marca tu posición y consulta tus coordenadas en CartoCiudad para cargar las áreas del prefijo postal correspondiente. Por ejemplo, para el CP 19044 muestra las áreas 19xxx. Si no se encuentra un prefijo disponible, puedes seguir viendo tu posición.
- El marcador de una dirección se retira al iniciar otra búsqueda o cambiar el prefijo.
- El **prefijo** son los dos primeros dígitos del CP y carga todos sus códigos: **no recorta por provincia**.
- Pulsa un área para consultar su CP. Los colores y líneas se explican en **Información**.
- **Lista de códigos postales** muestra los códigos del prefijo como botones. Escribe para filtrarlos y pulsa uno para ver su área; con Intro se elige el primero.
- El control **Capas** de Leaflet empieza plegado en móvil y desplegado en escritorio. Permite cambiar el fondo o activar capas como los límites administrativos del IGN. Pulsa **Plegar capas** para despejar el mapa y el icono de capas para volver a abrirlo.
- En escritorio, el prefijo, la lista de códigos, **Compartir vista** e **Información** están en una fila sobre el mapa. Los paneles se cierran con su botón, con Escape o pulsando fuera.
- En móvil, la barra inferior abre **Buscar**, **Explorar** (prefijo y lista de códigos) e **Información** (leyenda y alcance de los datos). **Compartir** está bajo el control de capas y los créditos del mapa se despliegan con su flecha.
- El WMS de **CartoCiudad aparece desde el zoom 11**. Las áreas estimadas y CartoCiudad están activados inicialmente.
- **Compartir vista** copia un enlace con prefijo, centro del mapa, zoom y CP seleccionado. Si el mapa está centrado en tu ubicación, el enlace incluye sus coordenadas.
- En el mapa incrustado, la rueda desplaza la página. Usa los botones de zoom o abre el mapa a toda ventana para acercar con la rueda.

La vista inicial muestra el prefijo `08`. Prefijo postal y provincia son
criterios distintos: un código puede abarcar más de una provincia.
Los GeoJSON se derivan del consolidado simplificado en WGS84 (EPSG:4326),
con seis decimales. No están destinados a mediciones precisas.

</details>

[Descargar los consolidados]({{ '/' | relative_url }}#archivos-disponibles) ·
[Inicio rápido y ejemplos]({{ '/ejemplos/' | relative_url }}) ·
[Fuentes y metodología]({{ '/' | relative_url }}#metodología-y-fuentes)

<details class="viewer-help" markdown="1">
<summary>Incrustar el visor en otra página</summary>

```html
<iframe src="https://dieghernan.github.io/codigospostales/visor/mapa/"
  title="Áreas postales estimadas de España"
  width="100%" height="650" allow="geolocation" allowfullscreen></iframe>
```

Cartografía de fondo y WMS mediante
[**Leaflet-providersESP**](https://dieghernan.github.io/leaflet-providersESP/).

</details>
