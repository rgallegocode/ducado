/**
 * Actualización de la app (service worker en modo autoUpdate). Al desplegar una versión nueva, el
 * service worker la instala unos segundos después de abrir la app y hay que recargar para usarla
 * (los archivos de la versión anterior dejan de estar en el servidor). Recargar en ese momento te
 * sacaba de la pantalla en la que estabas y perdías lo que tuvieras a medias, así que se espera a
 * que la app pase a segundo plano: al volver ya tienes la versión nueva, en la misma pantalla.
 */
export function reloadWhenHidden(
  doc: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'> = document,
  reload: () => void = () => window.location.reload(),
): void {
  if (doc.visibilityState === 'hidden') {
    reload();
    return;
  }
  const onChange = () => {
    if (doc.visibilityState !== 'hidden') return;
    doc.removeEventListener('visibilitychange', onChange);
    reload();
  };
  doc.addEventListener('visibilitychange', onChange);
}
