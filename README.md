# Sonora

Reproductor de música para PC y Android, con y sin conexión, letras sincronizadas y modo karaoke.
Una sola base de código: aplicación web instalable (PWA), sin dependencias.

## Ejecutar en local

```
node server.js
```

Abrir http://localhost:5180. En Chrome o Edge, el icono «Instalar» de la barra de direcciones la instala como app de escritorio.

## Qué incluye

- **Fuentes de música intercambiables** (`js/fuentes.js`): Audius (millones de pistas independientes), archivos importados
  y un **servidor personal** compatible con Subsonic (Navidrome, Gonic, Airsonic, Ampache). Se conecta en Ajustes;
  sus canciones aparecen primero en Buscar y en Inicio. La contraseña no se guarda, sólo un token.
- **YouTube** (`js/youtube.js`): reproductor oficial incrustado, con el video visible mientras suena (sobre la portada
  en la pantalla de reproducción o en una esquina). Un enlace de YouTube pegado en Buscar se reproduce sin configurar nada;
  con una clave gratuita de YouTube Data API v3 (Ajustes → «Activar la búsqueda en YouTube») aparecen los resultados
  en Buscar y «Lo más visto en YouTube» en Inicio. Las búsquedas se recuerdan 24 horas para cuidar la cuota.
  Letras sincronizadas y karaoke funcionan igual; los títulos se limpian («Official Video», «VEVO», «- Topic»).
- **Compartir hacia Sonora** (`share_target` en el manifiesto): con la app instalada en Android, «Compartir» en YouTube
  ofrece Sonora y la canción empieza a sonar. Si se comparte texto sin enlace de YouTube, se busca ese texto.
- **Radio del mundo** (`js/radio.js`): directorio abierto Radio Browser, con búsqueda por nombre, país y género.
- **Podcasts** (`js/podcasts.js`): populares, búsqueda y episodios del directorio de Apple; se pueden seguir y cada
  episodio se retoma donde se dejó. La descarga depende de que el servidor del podcast la permita.
- **Mixes** (`js/mixes.js`): nueve mixes por ánimo y actividad que se renuevan cada día, más un «Mix del día» según lo escuchado.
- **Traer de OfflineTune** (Biblioteca → Listas): copia de seguridad (listas, favoritas, biblioteca, emisoras y podcasts), listas M3U y archivos
  o carpeta de música. La copia no contiene audio; lo que no se traiga como archivo se reproduce en línea.
- **Importar listas** (`js/importar.js`, Biblioteca → Listas): CSV o ZIP de Exportify (Spotify), enlaces públicos de Deezer
  o texto «Artista - Título». Se importan los nombres; cada canción se localiza al reproducirla en la música guardada,
  el servidor personal, Audius y, con clave, YouTube.
- **Vinilo y onda** (`js/onda.js`): disco giratorio opcional y onda en la pantalla de reproducción. La onda es la real
  en canciones descargadas o importadas, y decorativa en las demás.
- **Buscar**: filtros «En línea», «Sin datos» (descargas e importadas) y «Videos» (YouTube); botón de descarga en cada
  resultado de las fuentes que lo permiten. La **cola automática** sigue con canciones parecidas al terminar (Ajustes).
- **Velocidad, transición y color**: de 0.5× a 2× sin alterar el tono (botón en la pantalla de reproducción, con valores
  separados para canciones y podcasts); transición gradual de 3 a 12 segundos y seis colores de acento en Ajustes.
- **Letras**: LRCLIB (letras sincronizadas por línea y, cuando existen, por palabra). Se guardan en caché.
- **Karaoke**: pantalla completa con relleno progresivo de cada línea, cuenta regresiva en los silencios,
  tres tamaños de texto y «Quitar voz» (cancelación del canal central conservando los graves).
- **Sin conexión**: descarga de canciones (audio, portada y letra en IndexedDB), importación de archivos
  propios (MP3, M4A, FLAC, OGG, WAV, con lectura de etiquetas ID3, portada y letra incrustadas)
  y trabajador de servicio que abre la app sin red.
- **Biblioteca**: Me gusta, listas propias, descargas, música del equipo y recientes. Retoma la sesión al volver.
- **Accesibilidad**: navegación completa por teclado (`?` muestra los atajos), etiquetas para lectores de pantalla,
  anuncios de cambio de canción, diálogos nativos con foco atrapado, tema claro/oscuro, alto contraste,
  animaciones reducidas y cuatro tamaños de letra.
- **Controles del sistema**: pantalla de bloqueo de Android, teclas multimedia y auriculares (Media Session).

## Archivos

| Archivo | Función |
|---|---|
| `index.html` | Estructura, iconos, reproductor, pantalla de reproducción y karaoke |
| `css/app.css` | Sistema visual y diseño adaptable (escritorio y móvil) |
| `js/app.js` | Vistas, navegación, letras, karaoke, descargas, importación, atajos |
| `js/player.js` | Cola, aleatorio, repetición, reducción de voz, Media Session |
| `js/fuentes.js` | Registro de fuentes: cada una aporta búsqueda y audio con la misma forma de pista |
| `js/subsonic.js`, `js/md5.js` | Fuente de servidor personal (protocolo Subsonic con token) |
| `js/youtube.js` | Fuente YouTube: búsqueda con clave, enlaces por oEmbed y motor del reproductor incrustado |
| `js/api.js` | Catálogo de Audius y réplicas de portadas |
| `js/lyrics.js` | Búsqueda y lectura de letras LRC |
| `js/tags.js` | Etiquetas ID3 de archivos importados |
| `js/db.js`, `js/store.js` | IndexedDB y estado del usuario |
| `sw.js` | Funcionamiento sin conexión |

## Límites conocidos

- Radio: sólo emisoras HTTPS y sin HLS. Radio y podcasts no admiten «Quitar voz» ni karaoke.
- El catálogo es de artistas independientes. La música de las grandes disqueras exige licencias
  comerciales (como las de Spotify o Apple Music); no hay API pública que la permita transmitir.
  Para escuchar esa música se puede importar desde archivos propios.
- No todas las canciones tienen letra en LRCLIB; las versiones y remezclas a veces no coinciden.
- «Quitar voz» depende de la mezcla: funciona mejor con voces centradas en estéreo.
- YouTube: sin descargas ni «Quitar voz» (el audio del reproductor incrustado no puede procesarse), con sus anuncios,
  y en el teléfono no suena con la pantalla apagada ni en segundo plano. Unas 100 búsquedas nuevas al día por clave.
  Algunos videos no permiten reproducirse fuera de YouTube; Sonora los salta con un aviso.

## Agregar una fuente

En `js/fuentes.js`, `registrar({ id, nombre, descargable, video, activa, buscar, urlAudio, alAzar })`.
Las pistas deben llevar `source` igual al `id` de su fuente. Para un servidor en internet, debe usar HTTPS
y permitir solicitudes desde el navegador (CORS).

## Publicación

Publicada con GitHub Pages en **https://roymtzvega-blip.github.io/sonora/** (HTTPS). Cada `git push` a `main`
actualiza el sitio en uno o dos minutos; al publicar cambios, suba `VERSION` en `sw.js` para renovar la caché.

- **Android**: abrir la dirección en Chrome → menú ⋮ → «Instalar app» (o «Agregar a la pantalla principal»).
- **Windows**: abrir la dirección en Chrome o Edge → icono de instalar en la barra de direcciones.
- **Clave de YouTube**: en la consola de Google, restrinja la clave a «Sitios web» con
  `https://roymtzvega-blip.github.io/*` (y `http://localhost:5180/*` si la usa en local).
- Los datos (Me gusta, listas, descargas, claves) viven en cada dispositivo; no se sincronizan entre ellos.

## Siguientes pasos

1. Empaquetar para tiendas si se desea: Android con Capacitor (APK/AAB) y Windows con Tauri o Electron.
