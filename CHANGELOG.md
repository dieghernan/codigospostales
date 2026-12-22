# Changelog

## En desarrollo

- El visor comparte el lenguaje visual de Leaflet-providersESP: el botón **Copiar enlace**, la barra inferior de móvil y los paneles pegados a los bordes de la pantalla.
- El aviso de carga de CartoCiudad desaparece al alejar el mapa por debajo del zoom 11, donde la capa no pide datos.
- Al incrustar el visor en otra página, su barra de navegación se oculta y deja más espacio al mapa.
- El visor incorpora el botón **Empezar de nuevo**, como Leaflet-providersESP, que vuelve a la vista inicial.
- La web migra de la skin Media a Laurel: tipografía Open Sans, nuevos iconos y banners en azul oscuro y lima, y la paleta de código del tema.
- La portada usa la cita de chulapa2 y permite ampliar el mapa, y la página 404 sugiere la dirección más parecida.
- La ayuda del prefijo del visor solo aparece en la barra de escritorio cuando cabe entera, y el título de la página del visor sigue los tamaños del tema.
- El visor ocupa la pantalla con la opción `fill_viewport` de chulapa2 en lugar de su propio CSS de altura completa.
- La barra de controles de escritorio y la barra inferior de móvil tienen altura fija, así que el mapa ya no se mueve cuando terminan de cargar las fuentes del tema.
- En móvil, elegir un prefijo en Explorar cierra la hoja para dejar ver sus áreas, como al elegir un código, y el anillo de foco de los campos de la hoja ya no queda recortado.
- El visor marca la sección abierta de la barra inferior con una línea superior, como Leaflet-providersESP. El panel de Información de escritorio toma la altura de su contenido, la hoja de Información en móvil ya no repite su título y todos los botones × comparten estilo. Las áreas parten de un 20 % de opacidad para que las calles se lean a escala de ciudad, y la ventana emergente del CP solo aparece al pulsar un área en el mapa.
- La web migra a chulapa2 y Bootstrap 6. El visor incorpora la navegación del tema y mantiene el selector de capas de Leaflet plegado en móvil y desplegado en escritorio, con el título «Capas del mapa» y un botón × de cierre como en Leaflet-providersESP. La barra de controles de escritorio se alinea con la navbar. Compartir vista abre una tarjeta flotante bajo su botón, que confirma la copia con un check y solo muestra el enlace cuando hay que copiarlo a mano.
- El visor reúne la búsqueda de CP y de dirección en un único campo, muestra la lista de códigos como botones, agrupa los controles de escritorio en una fila y, en móvil, pliega los créditos del mapa y deja tres accesos en la barra inferior.
- La web migra de la skin Focal a Media: tipografías Mona Sans y Source Serif 4, nuevos banners e iconos, y visor retematizado con la paleta de Media (selección en amarillo, acentos en verde).
- La web adopta la skin Focal, con nuevos banners, iconos y colores de selección en el visor.
- El visor unifica sus formularios con Focal, permite cerrar el enlace compartido y conserva los márgenes del tema en la página de presentación.
- El visor incorpora controles plegables en móvil, una leyenda lateral y estados de carga, y mejora el cierre del panel de capas y la selección de áreas.
- La web da acceso directo a los dos consolidados, muestra sus características y añade un inicio rápido con **R**, **Python** y **QGIS**.
- El visor permite buscar un código postal y compartir la vista sin incluir direcciones buscadas, con controles y leyenda en español.

## 1.0.0

Primera versión pública del conjunto de datos de códigos postales de España.

- Añade delimitaciones estimadas de los códigos postales de España en formato
  GeoPackage.
- Incluye una versión simplificada de las delimitaciones para visualización y
  uso web.
- Incorpora un proceso reproducible basado en direcciones de CartoCiudad y
  límites administrativos.
- Las áreas de códigos postales se estiman mediante teselaciones de Voronoi,
  recortadas a los límites administrativos y disueltas por código postal.
- Incluye una capa `pendientes` con los recintos administrativos que no han
  podido asignarse a un código postal.
- Documenta la metodología, las fuentes de datos y las principales
  limitaciones.
- Añade ejemplos de uso en **R** y **Python**.
- Añade metadatos de citación mediante `CITATION.cff`.

### Notas

Las delimitaciones de códigos postales son estimaciones obtenidas a partir de
datos abiertos y no representan los límites postales oficiales de Correos.
