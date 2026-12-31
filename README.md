# 💪 1xdía

Reto entre amigos: **el día 1 haces 1 flexión, el día 2 haces 2, el día 3 haces 3…**
Cada día subes un vídeo haciéndolas y los demás lo ven y lo validan.

## Instalar (Android)
Descarga **1xdia.apk** desde *Releases → 1xdía (última versión)* en el móvil e instálala
(permite *Instalar apps desconocidas* si te lo pide). Se compila sola con GitHub Actions en cada cambio.

## Cómo funciona
1. Uno crea el reto (nombre, ejercicio, fecha de inicio, +1/+2/+5 por día) y comparte el **código de 6 letras**.
2. Los demás se unen con el código.
3. Cada día la app te dice **cuántas tocan** y te avisa a la hora que elijas (y a las 22:00 si aún no has subido).
4. **Grabas desde la app**: la IA (opcional) cuenta las repeticiones, te **corrige la postura** en directo
   (cadera hundida/alta, bajar más) y te cuenta en voz alta. El vídeo lleva grabados el esqueleto,
   el contador, tu nombre, el día y la fecha/hora. También puedes subir un vídeo de la galería
   (se comprime y se cuenta con la IA).
5. Tus amigos ven el vídeo y votan **👍 Válido** o **🚩 No cuenta**. Si hay más 🚩 que 👍, ese día no cuenta.

### Reglas
- **Deuda acumulada**: si fallas un día, sigues en el día que toca pero debes las de ese día.
  Puedes recuperarlo subiendo el vídeo después (cuenta como "tarde": quita la deuda pero no suma racha).
- **Racha**: días seguidos cumplidos a tiempo.
- **Ranking**: menos deuda primero, luego más repeticiones totales.
- No se puede subir un día futuro (lo comprueba el servidor con la hora de Madrid).

## Privacidad y espacio
- Los vídeos están en un almacenamiento **privado**: solo los miembros del reto pueden verlos.
- La IA se ejecuta en el móvil; los fotogramas no se envían a ningún sitio.
- Para no gastar el espacio gratuito (1 GB), los vídeos se borran del servidor a los **21 días**
  (el registro del día se queda). Los vídeos van comprimidos a 480p (~6 MB/min).

## Técnico
- App web empaquetada con **Capacitor** (Android). Sin bundler: HTML + módulos JS.
- Backend: **Supabase** (auth email+contraseña, Postgres con RLS, Storage). Esquema en `supabase/schema.sql`.
- Detección de postura: **MediaPipe Pose** (incluido en la APK, funciona sin internet).
- `npm test` — tests de la lógica del reto y del contador de repeticiones.
- `npm run android:apk` — compila la APK en local (requiere Android SDK + Java 21).
