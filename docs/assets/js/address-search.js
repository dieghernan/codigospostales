// One search field for a postal code or an address. Five digits select a
// CP through onCode; anything else follows CartoCiudad's candidates/find flow.
// On desktop the field stays on the map; on phones the bar's launcher opens it.
window.addAddressSearch = (map, { launcher, onOpen, beforeSearch, onLocate, onCode, beginLoading }) => {
  const control = L.control({ position: 'topleft' });
  let reset;
  let collapse;
  let sync;

  control.onAdd = () => {
    const container = L.DomUtil.create('div', 'leaflet-bar postal-address-control');
    container.append(document.getElementById('postal-address-control').content.cloneNode(true));
    const panel = container.querySelector('#address-panel');
    const form = container.querySelector('#address-search');
    const query = container.querySelector('#address-query');
    const status = container.querySelector('#address-status');
    const results = container.querySelector('#address-results');
    let request;
    let marker;

    L.DomEvent.disableClickPropagation(container);
    L.DomEvent.disableScrollPropagation(container);

    const close = container.querySelector('#address-close');
    const mobile = () => !launcher.closest('nav').hidden;

    function positionPanel() {
      if (panel.hidden) return;
      const bounds = container.getBoundingClientRect();
      const mapBounds = map.getContainer().getBoundingClientRect();
      const viewport = window.visualViewport;
      const visibleBottom = Math.min(mapBounds.bottom, viewport ? viewport.offsetTop + viewport.height : innerHeight);
      panel.style.maxHeight = `${Math.max(80, visibleBottom - bounds.top - 8)}px`;
    }

    function cancel() {
      request?.abort();
      request = undefined;
      form.removeAttribute('aria-busy');
    }

    function clearResults() {
      results.replaceChildren();
      results.hidden = true;
      status.textContent = '';
    }

    function setOpen(open, restoreFocus = false) {
      if (!mobile()) {
        // The desktop field never closes: closing only clears what it shows.
        if (!open) {
          cancel();
          clearResults();
        }
        return;
      }
      panel.hidden = !open;
      launcher.setAttribute('aria-expanded', String(open));
      if (open) {
        onOpen();
        positionPanel();
        query.focus();
      } else {
        cancel();
        clearResults();
        if (restoreFocus) launcher.focus();
      }
    }

    reset = () => {
      cancel();
      marker?.remove();
      marker = undefined;
      clearResults();
    };
    collapse = () => {
      if (!panel.hidden) setOpen(false);
    };
    sync = () => {
      const phone = mobile();
      cancel();
      clearResults();
      panel.hidden = phone;
      launcher.setAttribute('aria-expanded', 'false');
      const label = phone ? 'Cerrar búsqueda' : 'Borrar búsqueda';
      close.setAttribute('aria-label', label);
      close.title = label;
      positionPanel();
    };

    launcher.addEventListener('click', () => setOpen(panel.hidden, true));
    close.addEventListener('click', () => {
      if (mobile()) {
        setOpen(false, true);
        return;
      }
      query.value = '';
      reset();
      query.focus();
    });
    query.addEventListener('focus', () => {
      if (!mobile()) onOpen();
    });
    container.addEventListener('keydown', event => {
      event.stopPropagation();
      if (event.key === 'Escape' && !panel.hidden) {
        event.preventDefault();
        setOpen(false, true);
      }
    });
    document.addEventListener('click', event => {
      if (!container.contains(event.target) && !launcher.contains(event.target)) collapse();
    }, true);
    map.on('resize', positionPanel);
    window.visualViewport?.addEventListener('resize', positionPanel);
    query.addEventListener('input', () => {
      cancel();
      clearResults();
    });

    async function run(message, failure, task) {
      cancel();
      const current = new AbortController();
      const { signal } = current;
      request = current;
      form.setAttribute('aria-busy', 'true');
      status.textContent = message;
      const finishLoading = beginLoading(message);
      try {
        await task(signal);
      } catch {
        if (!signal.aborted) status.textContent = failure;
      } finally {
        finishLoading();
        if (request === current) {
          request = undefined;
          form.removeAttribute('aria-busy');
        }
      }
    }

    function hasCoordinates(value) {
      return value && Number.isFinite(value.lat) && Number.isFinite(value.lng)
        && Math.abs(value.lat) <= 90 && Math.abs(value.lng) <= 180
        && !(value.lat === 0 && value.lng === 0);
    }

    async function getJSON(action, parameters, signal) {
      const url = new URL(`https://www.cartociudad.es/geocoder/api/geocoder/${action}`);
      url.search = new URLSearchParams(parameters);
      const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) });
      if (!response.ok) throw new Error('Servicio no disponible');
      return response.json();
    }

    function showAddress(candidate) {
      return run('Localizando dirección…', 'No se ha podido localizar esta dirección. Elige otro resultado o vuelve a intentarlo.', async signal => {
        marker?.remove();
        marker = undefined;
        const location = hasCoordinates(candidate) ? candidate
          : await getJSON('find', { id: candidate.id, type: candidate.type }, signal);
        if (signal.aborted) return;
        if (!hasCoordinates(location)) throw new Error('Coordenadas no disponibles');

        const { label, note } = await onLocate(candidate, location, signal);
        if (signal.aborted) return;
        const content = document.createElement('div');
        content.textContent = label;
        marker = L.marker([location.lat, location.lng], {
          alt: 'Dirección localizada',
          title: 'Dirección localizada',
          attribution: 'Geocodificación: <a href="https://www.cartociudad.es/">CartoCiudad (IGN/CNIG)</a>'
        }).addTo(map).bindPopup(content);
        map.setView([location.lat, location.lng], 16, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? { animate: false } : {});
        marker.openPopup();
        const returnFocus = results.contains(document.activeElement);
        results.hidden = true;
        status.textContent = `Dirección localizada. ${label}.${note}`;
        if (returnFocus) query.focus({ preventScroll: true });
      });
    }

    form.addEventListener('submit', event => {
      event.preventDefault();
      const value = query.value.trim();
      if (/^\d{5}$/.test(value)) {
        beforeSearch();
        reset();
        run(`Buscando CP ${value}…`, 'No se ha completado la búsqueda. Vuelve a intentarlo.', async signal => {
          const message = await onCode(value, signal);
          if (!signal.aborted) status.textContent = message;
        });
        return;
      }
      if (/^\d+$/.test(value)) {
        status.textContent = 'Un código postal tiene cinco dígitos.';
        return;
      }
      if (value.length < 3) {
        status.textContent = 'Introduce al menos tres caracteres.';
        return;
      }
      beforeSearch();
      reset();
      run('Buscando direcciones…', 'No se ha podido completar la búsqueda. Vuelve a intentarlo.', async signal => {
        const data = await getJSON('candidates', { q: value, limit: 5 }, signal);
        if (signal.aborted) return;
        if (!Array.isArray(data)) throw new Error('Respuesta no válida');
        const candidates = data.filter(item => item && typeof item.address === 'string'
          && (hasCoordinates(item) || (item.id != null && typeof item.type === 'string' && item.type))
        ).slice(0, 5);
        if (!candidates.length) {
          status.textContent = 'No se han encontrado direcciones. Prueba con calle, número y municipio.';
          return;
        }
        for (const candidate of candidates) {
          const item = document.createElement('li');
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'btn-text theme-primary';
          button.textContent = candidate.address + (candidate.postalCode ? ` · ${candidate.postalCode}` : '');
          button.addEventListener('click', () => showAddress(candidate));
          item.append(button);
          results.append(item);
        }
        results.hidden = false;
        status.textContent = `${candidates.length} resultados. Elige una dirección para situarla en el mapa.`;
      });
    });

    return container;
  };
  control.addTo(map);
  sync();
  return { reset, collapse, sync };
};
