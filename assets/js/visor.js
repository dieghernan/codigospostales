(() => {
  const container = document.getElementById('postal-map');
  if (!container) return;

  const status = document.getElementById('map-status');
  const select = document.getElementById('postal-prefix');
  const loading = document.getElementById('map-loading');
  const pendingLoads = new Map();
  const legend = document.querySelector('.postal-legend');
  const legendPanel = legend.querySelector('.postal-legend-content');

  function positionLegend() {
    const bounds = container.getBoundingClientRect();
    const mobile = window.matchMedia('(max-width: 600px)').matches;
    const attribution = container.querySelector('.leaflet-control-attribution');
    const footerHeight = attribution?.getBoundingClientRect().height || 0;
    legendPanel.style.setProperty('--legend-top', `${Math.max(10, bounds.top + (mobile ? 82 : 10))}px`);
    legendPanel.style.setProperty('--legend-bottom', `${Math.max(10, window.innerHeight - bounds.bottom + footerHeight + 10)}px`);
    legendPanel.style.setProperty('--legend-right', `${Math.max(10, window.innerWidth - bounds.right + (mobile ? 10 : 64))}px`);
    legendPanel.style.setProperty('--legend-width', `${Math.min(320, Math.max(0, bounds.width - (mobile ? 20 : 74)))}px`);
  }

  function beginLoading(message) {
    const token = Symbol();
    pendingLoads.set(token, message);
    renderLoading();
    return () => {
      pendingLoads.delete(token);
      renderLoading();
    };
  }

  function renderLoading() {
    loading.hidden = pendingLoads.size === 0;
    container.setAttribute('aria-busy', String(pendingLoads.size > 0));
    if (pendingLoads.size) {
      document.getElementById('map-loading-text').textContent =
        [...pendingLoads.values()].at(-1);
    }
  }

  const finishStartup = beginLoading('Cargando catálogo de prefijos…');
  if (!window.L || !L.tileLayer.providerESP) {
    finishStartup();
    status.dataset.state = 'error';
    status.textContent =
      'No se ha podido cargar Leaflet. Recarga la página para reintentar.';
    return;
  }

  const saved = new URLSearchParams(window.location.hash.slice(1));
  const savedView = ['lat', 'lng', 'zoom'].every(key =>
    saved.has(key) && saved.get(key).trim() !== '' && Number.isFinite(Number(saved.get(key)))
  ) && Math.abs(Number(saved.get('lat'))) <= 85
    && Math.abs(Number(saved.get('lng'))) <= 180
    && Number(saved.get('zoom')) >= 0 && Number(saved.get('zoom')) <= 18;
  let selectedCode;
  let ready = false;

  const map = L.map(container, {
    preferCanvas: true,
    scrollWheelZoom: window.self === window.top,
    minZoom: 0,
    maxZoom: 18,
    zoomControl: false
  }).setView([40.4, -3.7], 8);
  L.control.zoom({ zoomInTitle: 'Acercar', zoomOutTitle: 'Alejar' }).addTo(map);
  map.on('popupopen', event => {
    const close = event.popup.getElement().querySelector('.leaflet-popup-close-button');
    if (close) {
      close.title = 'Cerrar ventana';
      close.setAttribute('aria-label', 'Cerrar ventana');
      close.addEventListener('keydown', keyEvent => {
        if (keyEvent.key === 'Enter' || keyEvent.key === ' ') {
          keyEvent.preventDefault();
          map.closePopup(event.popup);
          map.getContainer().focus();
        }
      });
    }
  });

  const selectedStyle = {
    color: '#242424', weight: 4, fillColor: '#ffc017', fillOpacity: 0.5
  };
  const hoverStyle = {
    color: '#142c3d', weight: 3, fillColor: '#58a879', fillOpacity: 0.5
  };
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const styleAnimations = new WeakMap();

  function stopStyleAnimation(layer) {
    cancelAnimationFrame(styleAnimations.get(layer));
    styleAnimations.delete(layer);
  }

  function transitionStyle(layer, target) {
    stopStyleAnimation(layer);
    if (reducedMotion.matches) {
      layer.setStyle(target);
      return;
    }
    const start = { ...layer.options };
    const started = performance.now();
    const channels = color => color.slice(1).match(/../g).map(value => parseInt(value, 16));
    const from = channels(start.fillColor);
    const to = channels(target.fillColor);
    function frame(now) {
      const progress = Math.min(1, (now - started) / 180);
      const eased = progress * (2 - progress);
      layer.setStyle({
        ...target,
        fillColor: '#' + from.map((value, index) =>
          Math.round(value + (to[index] - value) * eased).toString(16).padStart(2, '0')
        ).join(''),
        fillOpacity: start.fillOpacity + (target.fillOpacity - start.fillOpacity) * eased
      });
      if (progress < 1) {
        styleAnimations.set(layer, requestAnimationFrame(frame));
      } else {
        styleAnimations.delete(layer);
      }
    }
    styleAnimations.set(layer, requestAnimationFrame(frame));
  }

  const backgroundStatus = document.getElementById('map-background-status');
  const backgroundText = document.getElementById('map-background-text');
  const rasterStates = new Map();
  function renderBackgroundStatus() {
    const active = [...rasterStates].filter(([layer]) => map.hasLayer(layer));
    const state = active.find(([, value]) => value.pending)?.[1]
      || active.find(([, value]) => value.failed || value.slow)?.[1];
    backgroundStatus.hidden = !state;
    if (!state) return;
    const label = state.name.charAt(0).toUpperCase() + state.name.slice(1);
    const source = state.name.replace(/^el /, 'del ').replace(/^la /, 'de la ');
    backgroundStatus.dataset.state = state.pending ? 'loading' : 'error';
    backgroundText.textContent = state.pending
      ? `Cargando ${state.name}…`
      : state.slow
        ? `${label} está tardando en responder. Prueba otra capa en Capas.`
        : `No se ha podido cargar parte ${source}. Prueba otra capa en Capas.`;
  }
  function watchRaster(layer, name) {
    const state = { name, pending: false, failed: false, slow: false, timer: undefined };
    rasterStates.set(layer, state);
    layer.on('loading', () => {
      clearTimeout(state.timer);
      state.pending = true;
      state.failed = false;
      state.slow = false;
      state.timer = setTimeout(() => {
        state.pending = false;
        state.slow = true;
        renderBackgroundStatus();
      }, 15000);
      renderBackgroundStatus();
    });
    layer.on('tileerror', () => {
      state.failed = true;
      renderBackgroundStatus();
    });
    layer.on('load', () => {
      clearTimeout(state.timer);
      state.pending = false;
      state.slow = false;
      renderBackgroundStatus();
    });
    layer.on('remove', () => {
      clearTimeout(state.timer);
      state.pending = false;
      state.failed = false;
      state.slow = false;
      renderBackgroundStatus();
    });
    return layer;
  }
  const gris = watchRaster(L.tileLayer.providerESP('IGNBase.Gris'), 'el fondo cartográfico').addTo(map);
  const base = watchRaster(L.tileLayer.providerESP('IGNBase'), 'el fondo cartográfico');
  const pnoa = watchRaster(L.tileLayer.providerESP('PNOA'), 'el fondo cartográfico');

  const cartociudad = watchRaster(L.tileLayer.providerESP('Cartociudad.CodigosPostales'), 'la capa CartoCiudad').addTo(map);

  const limites = watchRaster(L.tileLayer.providerESP('UnidadesAdm.Limites'), 'la capa de límites administrativos');

  const postal = L.geoJSON(null, {
    style: {
      color: '#1a3446',
      weight: 1.8,
      fillColor: '#2e8b57',
      fillOpacity: 0.3
    },

    onEachFeature(feature, layer) {
      layer.on('remove', () => stopStyleAnimation(layer));
      const label = document.createElement('strong');
      label.textContent = `Código postal ${feature.properties.COD_POSTAL}`;
      layer.bindPopup(label);

      layer.on({
        click() {
          selectCode(feature.properties.COD_POSTAL, false);
        },
        mouseover(event) {
          const polygon = event.target;

          transitionStyle(polygon, feature.properties.COD_POSTAL === selectedCode
            ? selectedStyle : hoverStyle);

          polygon.bringToFront();
        },

        mouseout(event) {
          if (feature.properties.COD_POSTAL === selectedCode) {
            transitionStyle(event.target, selectedStyle);
          } else {
            transitionStyle(event.target, postal.options.style);
          }
        }
      });
    },

    attribution:
      'Elaboración: <a href="https://dieghernan.github.io/">dieghernan</a>' +
      ' · CartoCiudad (IGN/CNIG)' +
      ' · <a href="https://doi.org/10.5281/zenodo.15345101">Goerlich y Pérez Vázquez (2025)</a>'
  }).addTo(map);

  // Mostrar el acceso a toda ventana cuando el visor esté incrustado.
  if (window.self !== window.top) {
    const fullWindowControl = L.control({ position: 'topright' });

    fullWindowControl.onAdd = function () {
      const control = L.DomUtil.create(
        'div',
        'leaflet-bar postal-full-window'
      );

      const link = L.DomUtil.create('a', '', control);

      // La URL del documento actual corresponde a /visor/mapa/.
      link.href = window.location.href;
      link.target = '_top';
      link.title = 'Abrir el mapa a toda ventana';
      link.setAttribute('aria-label', 'Abrir el mapa a toda ventana');
      link.textContent = '⛶';

      L.DomEvent.disableClickPropagation(control);
      L.DomEvent.disableScrollPropagation(control);

      return control;
    };

    fullWindowControl.addTo(map);
  }

  const layersControl = L.control.layers(
    {
      'IGNBase Gris': gris,
      IGNBase: base,
      PNOA: pnoa
    },
    {
      'CartoCiudad · CP (zoom ≥ 11)': cartociudad,
      'Límites administrativos · IGN': limites,
      'Códigos postales estimados': postal
    },
    { collapsed: true }
  ).addTo(map);

  // Leaflet's collapsed layer switch has an English accessible name by default.
  const layersLink = container.querySelector('.leaflet-control-layers-toggle');
  layersLink.title = 'Capas';
  layersLink.setAttribute('aria-label', 'Capas');
  const layersPanel = layersControl.getContainer();
  // Keep the panel stable until the user dismisses it explicitly or clicks outside.
  L.DomEvent.off(layersPanel, 'mouseenter mouseleave');
  layersPanel.querySelector('.leaflet-control-layers-list').id = 'postal-layer-options';
  layersLink.setAttribute('aria-controls', 'postal-layer-options');
  layersLink.setAttribute('aria-expanded', 'false');
  new MutationObserver(() => {
    const expanded = layersPanel.classList.contains('leaflet-control-layers-expanded');
    layersLink.setAttribute('aria-expanded', String(expanded));
    if (expanded) legend.open = false;
  }).observe(layersPanel, { attributes: true, attributeFilter: ['class'] });
  layersLink.addEventListener('keydown', event => {
    if (event.key === ' ') {
      event.preventDefault();
      layersControl.expand();
    }
  });
  const layersClose = document.createElement('button');
  layersClose.type = 'button';
  layersClose.className = 'layers-close';
  layersClose.setAttribute('aria-label', 'Cerrar capas');
  layersClose.textContent = '×';
  layersPanel.prepend(layersClose);
  layersClose.addEventListener('click', () => {
    layersControl.collapse();
    layersLink.focus();
  });
  document.addEventListener('click', event => {
    if (!layersPanel.contains(event.target)) layersControl.collapse();
  }, true);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && layersPanel.classList.contains('leaflet-control-layers-expanded')) {
      layersControl.collapse();
      layersLink.focus();
    }
  });
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => {
      map.invalidateSize({ pan: false, debounceMoveend: true });
      positionLegend();
    }).observe(container);
  }
  window.addEventListener('resize', positionLegend);

  L.control.scale({ imperial: false }).addTo(map);

  let request;
  let loadedPrefix;
  let geolocationRequest;
  let userMarker;
  let userCenter;

  const locateControl = L.control({ position: 'topleft' });
  locateControl.onAdd = () => {
    const control = L.DomUtil.create('div', 'leaflet-bar postal-locate');
    const button = L.DomUtil.create('button', '', control);
    button.type = 'button';
    button.title = 'Localizarme';
    button.setAttribute('aria-label', 'Localizarme');
    button.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 1v4m0 14v4M1 12h4m14 0h4"/></svg>';
    const feedback = L.DomUtil.create('div', 'postal-locate-status', control);
    feedback.setAttribute('role', 'status');
    L.DomEvent.disableClickPropagation(control);
    L.DomEvent.disableScrollPropagation(control);

    // The result note is transient: it would otherwise stay over the map.
    let feedbackTimer;
    const clearFeedback = () => {
      clearTimeout(feedbackTimer);
      feedback.textContent = '';
    };
    new MutationObserver(() => {
      clearTimeout(feedbackTimer);
      if (feedback.textContent) feedbackTimer = setTimeout(clearFeedback, 6000);
    }).observe(feedback, { childList: true, characterData: true, subtree: true });
    // Area clicks stop at the layer, so also clear when one opens its popup.
    map.on('click dragstart popupopen', clearFeedback);

    button.addEventListener('click', async () => {
      if (!navigator.geolocation) {
        feedback.textContent = 'Tu navegador no permite obtener la ubicación.';
        return;
      }
      if (!ready) {
        feedback.textContent = 'Espera a que cargue el mapa.';
        return;
      }

      resetAddressSearch();
      ++codeSearch;
      const current = new AbortController();
      geolocationRequest = current;
      feedback.textContent = '';
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      const finishLoading = beginLoading('Buscando tu ubicación…');

      try {
        const { coords } = await new Promise((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            timeout: 10000,
            maximumAge: 60000
          });
        });
        if (current.signal.aborted) return;

        userCenter = L.latLng(coords.latitude, coords.longitude);
        userMarker = L.circleMarker(userCenter, {
          pane: 'user-location',
          renderer: userLocationRenderer,
          radius: 7,
          color: '#fff',
          weight: 2,
          fillColor: '#0969da',
          fillOpacity: 1
        }).addTo(map).bindTooltip('Tu ubicación');
        map.setView(userCenter, 14, { animate: false });

        const code = await lookupPostalCode(coords, current.signal);
        if (current.signal.aborted) return;

        const prefix = /^\d{5}$/.test(code) ? code.slice(0, 2) : null;
        if (!prefix || ![...select.options].some(option => option.value === prefix)) {
          feedback.textContent = 'Ubicación encontrada. No se ha encontrado un prefijo postal disponible.';
          return;
        }

        select.value = prefix;
        if (loadedPrefix !== prefix || status.dataset.state === 'loading') {
          const loaded = await loadPrefix({ fit: false, signal: current.signal });
          if (current.signal.aborted) return;
          if (!loaded) {
            feedback.textContent = `Ubicación encontrada. No se han podido cargar las áreas ${prefix}xxx.`;
            return;
          }
        }
        if (!map.hasLayer(postal)) postal.addTo(map);
        feedback.textContent = `Ubicación encontrada. Se muestran las áreas ${prefix}xxx.`;
      } catch (error) {
        if (!current.signal.aborted) {
          feedback.textContent = error.code === 1
            ? 'No has dado permiso para acceder a tu ubicación.'
            : 'No se ha podido obtener tu ubicación. Inténtalo de nuevo.';
        }
      } finally {
        finishLoading();
        button.disabled = false;
        button.removeAttribute('aria-busy');
      }
    });
    return control;
  };
  // With preferCanvas, a marker in its own pane gets a canvas covering the
  // whole map above the postal areas, which swallows every click on them.
  // Draw it with SVG and let the pane pass events through, so only the dot
  // itself (for its tooltip) is interactive.
  const userLocationPane = map.createPane('user-location');
  userLocationPane.style.zIndex = '450';
  userLocationPane.style.pointerEvents = 'none';
  const userLocationRenderer = L.svg({ pane: 'user-location' });
  locateControl.addTo(map);

  async function lookupPostalCode(coords, signal) {
    const url = new URL('https://www.cartociudad.es/geocoder/api/geocoder/reverseGeocode');
    url.searchParams.set('lat', coords.latitude);
    url.searchParams.set('lon', coords.longitude);

    try {
      const response = await fetch(url, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(10000)])
      });
      if (response.ok) {
        const result = await response.json();
        return String(result?.postalCode ?? '');
      }
    } catch {
      // La posición sigue visible aunque falle la consulta del código postal.
    }
    return '';
  }

  async function loadPrefix({ fit = true, signal } = {}) {
    request?.abort();

    const current = new AbortController();
    request = current;
    const cancel = () => current.abort();
    signal?.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted) cancel();

    const prefix = select.value;
    status.dataset.state = 'loading';
    status.textContent = 'Cargando…';
    const finishLoading = beginLoading(`Cargando áreas ${prefix}xxx…`);

    try {
      const response = await fetch(
        `${container.dataset.source}cp-${prefix}.geojson`,
        { signal: current.signal }
      );

      if (!response.ok) {
        throw new Error('No se han podido descargar los datos');
      }

      const data = await response.json();

      if (current.signal.aborted) return false;

      if (!Array.isArray(data.features) || !data.features.length) {
        throw new Error('Dominio vacío');
      }

      postal.clearLayers().addData(data);
      loadedPrefix = prefix;
      codeFilter.value = '';
      renderCodeList();
      selectedCode = undefined;
      document.getElementById('postal-code-status').textContent = '';

      if (fit) {
        map.fitBounds(postal.getBounds(), {
          padding: [16, 16],
          maxZoom: 12
        });
      }

      status.dataset.state = 'ready';
      status.textContent = `${data.features.length} CP`;

      saveView();

      return true;
    } catch (error) {
      if (error.name === 'AbortError') {
        return false;
      }

      const previous = loadedPrefix
        ? ` Se mantiene el dominio ${loadedPrefix}xxx.`
        : '';

      status.dataset.state = 'error';
      status.textContent =
        `No se ha podido cargar ${prefix}xxx.${previous}` +
        ' Elige otro prefijo o recarga la página para reintentar.';

      if (loadedPrefix) {
        select.value = loadedPrefix;
      }

      return false;
    } finally {
      signal?.removeEventListener('abort', cancel);
      if (current.signal.aborted && request === current && loadedPrefix) {
        select.value = loadedPrefix;
        status.dataset.state = 'ready';
        status.textContent = `${postal.getLayers().length} CP`;
      }
      finishLoading();
    }
  }

  select.addEventListener('change', () => {
    resetAddressSearch();
    ++codeSearch;
    document.getElementById('postal-code-status').textContent = '';
    loadPrefix();
  });

  function saveView() {
    if (!ready || !loadedPrefix) return;
    const center = map.getCenter();
    if (userCenter?.equals(center)) return;
    window.history.replaceState(null, '', viewUrl());
  }

  function viewUrl() {
    const center = map.getCenter();
    const state = new URLSearchParams({
      prefix: loadedPrefix,
      lat: center.lat.toFixed(5),
      lng: center.lng.toFixed(5),
      zoom: String(map.getZoom())
    });
    if (selectedCode) state.set('cp', selectedCode);
    // Address queries and markers deliberately stay out of the shared URL.
    const url = new URL(window.location.href);
    url.hash = state;
    return url.href;
  }

  map.on('moveend', saveView);

  function selectCode(code, fit = true) {
    map.closePopup();
    let match;
    postal.eachLayer(layer => {
      stopStyleAnimation(layer);
      if (layer.feature.properties.COD_POSTAL === code) match = layer;
      postal.resetStyle(layer);
    });
    if (!match) {
      selectedCode = undefined;
      saveView();
      return false;
    }
    selectedCode = code;
    match.setStyle(selectedStyle).bringToFront();
    if (fit) map.fitBounds(match.getBounds(), { padding: [24, 24], maxZoom: 16 });
    match.openPopup();
    document.getElementById('postal-code').value = code;
    document.getElementById('postal-code-status').textContent =
      `CP ${code}: área estimada seleccionada.`;
    saveView();
    return true;
  }

  let codeSearch = 0;
  const codeBrowser = document.querySelector('.postal-code-browser');
  const codeFilter = document.getElementById('code-filter');
  const codeList = document.getElementById('code-list');
  function positionCodeBrowser() {
    const top = document.querySelector('.postal-map-actions').getBoundingClientRect().bottom;
    const bottom = container.querySelector('.leaflet-control-attribution').getBoundingClientRect().top;
    codeBrowser.style.setProperty('--code-list-height', `${Math.max(80, bottom - top - 10)}px`);
  }
  window.addEventListener('resize', positionCodeBrowser);
  codeBrowser.addEventListener('toggle', () => {
    if (codeBrowser.open) {
      legend.open = false;
      layersControl.collapse();
      positionCodeBrowser();
    }
  });
  function renderCodeList() {
    const codes = [...new Set(postal.getLayers().map(layer => layer.feature.properties.COD_POSTAL))]
      .sort().filter(code => code.startsWith(codeFilter.value.trim()));
    codeList.replaceChildren(...codes.map(code => new Option(code, code)));
    codeList.selectedIndex = codes.length ? 0 : -1;
    document.getElementById('code-list-status').textContent = `${codes.length} CP disponibles.`;
    document.querySelector('#browse-codes button').disabled = !codes.length;
  }
  codeFilter.addEventListener('input', renderCodeList);
  document.getElementById('browse-codes').addEventListener('submit', event => {
    event.preventDefault();
    if (!codeList.value) return;
    resetAddressSearch();
    ++codeSearch;
    document.getElementById('tab-cp').click();
    selectCode(codeList.value);
    codeBrowser.open = false;
    codeBrowser.querySelector('summary').focus();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && codeBrowser.open) {
      codeBrowser.open = false;
      codeBrowser.querySelector('summary').focus();
    }
  });
  document.addEventListener('click', event => {
    if (!codeBrowser.contains(event.target)) codeBrowser.open = false;
  }, true);
  document.getElementById('postal-search').addEventListener('submit', async event => {
    event.preventDefault();
    resetAddressSearch();
    const search = ++codeSearch;
    const code = document.getElementById('postal-code').value.trim();
    const codeStatus = document.getElementById('postal-code-status');
    if (!/^\d{5}$/.test(code)) {
      codeStatus.textContent = 'Introduce un código postal de cinco dígitos.';
      return;
    }
    if (select.disabled) {
      codeStatus.textContent = 'Espera a que cargue el catálogo de prefijos.';
      return;
    }
    const prefix = code.slice(0, 2);
    if (![...select.options].some(option => option.value === prefix)) {
      codeStatus.textContent = `El prefijo ${prefix} no está disponible en el visor.`;
      return;
    }
    codeStatus.textContent = `Buscando CP ${code}…`;
    const finishLoading = beginLoading(`Buscando CP ${code}…`);
    try {
      if (loadedPrefix !== prefix) {
        select.value = prefix;
        const loaded = await loadPrefix();
        if (search !== codeSearch) return;
        if (!loaded) {
          codeStatus.textContent = 'No se ha completado la búsqueda. Vuelve a intentarlo.';
          return;
        }
      }
      if (!selectCode(code)) {
        codeStatus.textContent = `El CP ${code} no está en las áreas publicadas. Esto no implica que no exista.`;
      }
    } finally {
      finishLoading();
    }
  });

  const sharePanel = document.getElementById('share-panel');
  function closeShare() {
    sharePanel.hidden = true;
    document.getElementById('share-url').hidden = true;
    document.getElementById('share-status').textContent = '';
    document.getElementById('share-view').focus();
  }
  document.getElementById('share-close').addEventListener('click', closeShare);
  sharePanel.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeShare();
    }
  });
  document.getElementById('share-view').addEventListener('click', async () => {
    const shareStatus = document.getElementById('share-status');
    const field = document.getElementById('share-url');
    field.value = loadedPrefix ? viewUrl() : window.location.href;
    sharePanel.hidden = false;
    field.hidden = false;
    try {
      await navigator.clipboard.writeText(field.value);
      if (sharePanel.hidden) return;
      shareStatus.textContent = 'Enlace copiado. No incluye direcciones buscadas.';
    } catch {
      if (sharePanel.hidden) return;
      field.focus();
      field.select();
      shareStatus.textContent = 'Copia el enlace del campo para compartir esta vista.';
    }
  });

  const addressForm = document.getElementById('address-search');
  const addressQuery = document.getElementById('address-query');
  const addressStatus = document.getElementById('address-status');
  const addressResults = document.getElementById('address-results');

  let addressRequest;
  let locationRequest;
  let addressMarker;
  let addressSelection = 0;

  function removeAddressMarker() {
    addressMarker?.remove();
    addressMarker = undefined;
  }

  function removeUserMarker() {
    userMarker?.remove();
    userMarker = undefined;
    userCenter = undefined;
  }

  // Every new search or prefix change starts from a clean map: drop the
  // previous address marker and location dot. Geolocation and address
  // search add their own marker after calling this.
  function resetAddressSearch() {
    geolocationRequest?.abort();
    removeUserMarker();
    ++addressSelection;
    addressRequest?.abort();
    locationRequest?.abort();
    addressRequest = undefined;
    locationRequest = undefined;
    removeAddressMarker();
    addressResults.replaceChildren();
    addressResults.hidden = true;
    addressStatus.textContent = '';
    addressForm.removeAttribute('aria-busy');
  }

  function hasCoordinates(value) {
    return value != null
      && Number.isFinite(value.lat)
      && Number.isFinite(value.lng)
      && Math.abs(value.lat) <= 90
      && Math.abs(value.lng) <= 180
      && !(value.lat === 0 && value.lng === 0);
  }

  async function showAddress(candidate) {
    const selection = ++addressSelection;
    removeAddressMarker();

    locationRequest?.abort();

    const current = new AbortController();
    locationRequest = current;

    const timeout = setTimeout(() => current.abort(), 15000);
    addressStatus.textContent = 'Localizando dirección…';
    const finishLoading = beginLoading('Localizando dirección…');

    try {
      let location = candidate;

      // Algunas calles llegan con coordenadas provisionales 0,0.
      // En ese caso se consulta su ubicación real mediante /find.
      if (!hasCoordinates(location)) {
        if (candidate.id == null || !candidate.type) {
          throw new Error('Falta el identificador de la dirección');
        }

        const url = new URL(
          'https://www.cartociudad.es/geocoder/api/geocoder/find'
        );

        url.searchParams.set('id', candidate.id);
        url.searchParams.set('type', candidate.type);

        const response = await fetch(url, {
          signal: current.signal
        });

        if (!response.ok) {
          throw new Error('No se ha podido localizar');
        }

        location = await response.json();
      }

      if (selection !== addressSelection || current.signal.aborted) {
        return;
      }

      if (!hasCoordinates(location)) {
        throw new Error('Coordenadas no disponibles');
      }

      clearTimeout(timeout);

      const code = String(
        location.postalCode || candidate.postalCode || ''
      );

      const province = String(
        location.provinceCode || candidate.provinceCode || ''
      );

      const prefix = /^\d{5}$/.test(code)
        ? code.slice(0, 2)
        : (/^\d{2}$/.test(province) ? province : null);

      let loaded = true;

      if (prefix && loadedPrefix !== prefix) {
        const available = [...select.options].some(
          option => option.value === prefix
        );

        if (available && !select.disabled) {
          select.value = prefix;
          loaded = await loadPrefix({ fit: false, signal: current.signal });
        } else {
          loaded = false;
        }
      }

      if (selection !== addressSelection) return;

      const label = document.createElement('div');
      label.textContent =
        candidate.address +
        (code ? ` · CP ${code} (CartoCiudad)` : '');

      addressMarker = L.marker([location.lat, location.lng], {
        alt: 'Dirección localizada', title: 'Dirección localizada'
      })
        .addTo(map)
        .bindPopup(label);

      map.setView([location.lat, location.lng], 16);
      addressMarker.openPopup();

      const returnFocus = addressResults.contains(document.activeElement);
      addressResults.hidden = true;
      if (returnFocus) document.getElementById('address-query').focus();

      addressStatus.textContent = 'Dirección localizada.';
      addressStatus.textContent += ` ${candidate.address}${code ? ` · CP ${code} (CartoCiudad)` : ''}.`;

      if (!prefix || !loaded) {
        addressStatus.textContent +=
          ' No se han cargado las áreas postales de esta dirección; comprueba el selector de prefijo.';
      } else if (!/^\d{5}$/.test(code)) {
        addressStatus.textContent +=
          ` CartoCiudad no devuelve un código postal; se muestran como referencia los polígonos del prefijo ${prefix}, a partir de la provincia.`;
      }
    } catch {
      if (selection === addressSelection) {
        addressStatus.textContent =
          'No se ha podido localizar esta dirección. Elige otro resultado o vuelve a intentarlo.';
      }
    } finally {
      clearTimeout(timeout);
      finishLoading();
    }
  }

  addressForm.addEventListener('submit', async event => {
    event.preventDefault();

    const query = addressQuery.value.trim();

    if (query.length < 3) {
      addressStatus.textContent =
        'Introduce al menos tres caracteres.';
      return;
    }

    resetAddressSearch();

    const current = new AbortController();
    addressRequest = current;

    const timeout = setTimeout(() => current.abort(), 15000);

    addressResults.replaceChildren();
    addressResults.hidden = true;
    addressStatus.textContent = 'Buscando direcciones…';
    addressForm.setAttribute('aria-busy', 'true');
    const finishLoading = beginLoading('Buscando direcciones…');

    try {
      const url = new URL(
        'https://www.cartociudad.es/geocoder/api/geocoder/candidates'
      );

      url.searchParams.set('q', query);
      url.searchParams.set('limit', '5');

      const response = await fetch(url, {
        signal: current.signal
      });

      if (!response.ok) {
        throw new Error('Servicio no disponible');
      }

      const data = await response.json();

      if (addressRequest !== current || current.signal.aborted) {
        return;
      }

      if (!Array.isArray(data)) {
        throw new Error('Respuesta no válida');
      }

      const candidates = data.filter(item =>
        item &&
        typeof item.address === 'string' &&
        (
          hasCoordinates(item) ||
          (item.id != null && item.type)
        )
      ).slice(0, 5);

      if (!candidates.length) {
        addressStatus.textContent =
          'No se han encontrado direcciones. Prueba con calle, número y municipio.';
        return;
      }

      for (const candidate of candidates) {
        const item = document.createElement('li');
        const button = document.createElement('button');

        button.type = 'button';
        button.textContent =
          candidate.address +
          (candidate.postalCode ? ` · ${candidate.postalCode}` : '');

        button.addEventListener('click', () => {
          showAddress(candidate);
        });

        item.append(button);
        addressResults.append(item);
      }

      addressResults.hidden = false;
      addressStatus.textContent =
        `${candidates.length} resultados. Elige una dirección para situarla en el mapa.`;
    } catch {
      if (addressRequest === current) {
        addressStatus.textContent =
          'No se ha podido completar la búsqueda. Vuelve a intentarlo.';
      }
    } finally {
      clearTimeout(timeout);
      finishLoading();

      if (addressRequest === current) {
        addressForm.removeAttribute('aria-busy');
      }
    }
  });

  (async () => {
    try {
      const response = await fetch(
        `${container.dataset.source}prefijos.json`
      );

      if (!response.ok) {
        throw new Error('No se ha podido cargar el catálogo');
      }

      const prefixes = await response.json();

      if (
        !Array.isArray(prefixes) ||
        !prefixes.length ||
        !prefixes.every(prefix => /^\d{2}$/.test(prefix))
      ) {
        throw new Error('Catálogo no válido');
      }

      // Nombres de referencia del prefijo, no límites del filtro postal.
      const names = [
        'Álava', 'Albacete', 'Alicante', 'Almería', 'Ávila', 'Badajoz',
        'Illes Balears', 'Barcelona', 'Burgos', 'Cáceres', 'Cádiz', 'Castellón',
        'Ciudad Real', 'Córdoba', 'A Coruña', 'Cuenca', 'Girona', 'Granada',
        'Guadalajara', 'Gipuzkoa', 'Huelva', 'Huesca', 'Jaén', 'León', 'Lleida',
        'La Rioja', 'Lugo', 'Madrid', 'Málaga', 'Murcia', 'Navarra', 'Ourense',
        'Asturias', 'Palencia', 'Las Palmas', 'Pontevedra', 'Salamanca',
        'Santa Cruz de Tenerife', 'Cantabria', 'Segovia', 'Sevilla', 'Soria',
        'Tarragona', 'Teruel', 'Toledo', 'Valencia', 'Valladolid', 'Bizkaia',
        'Zamora', 'Zaragoza', 'Ceuta', 'Melilla'
      ];

      select.replaceChildren(...prefixes.map(prefix => {
        const name = names[Number(prefix) - 1];

        return new Option(
          name ? `${prefix} · ${name}` : prefix,
          prefix
        );
      }));

      select.value = prefixes.includes(saved.get('prefix'))
        ? saved.get('prefix')
        : (prefixes.includes('08') ? '08' : prefixes[0]);
      select.disabled = false;

      const loaded = await loadPrefix({ fit: !savedView });
      if (savedView) {
        map.setView([Number(saved.get('lat')), Number(saved.get('lng'))], Number(saved.get('zoom')));
      }
      if (loaded && /^\d{5}$/.test(saved.get('cp') || '')) {
        if (!selectCode(saved.get('cp'), !savedView)) {
          document.getElementById('postal-code-status').textContent =
            'El CP del enlace no está en las áreas del prefijo seleccionado.';
        }
      }
      ready = true;
      saveView();
    } catch {
      status.dataset.state = 'error';
      status.textContent =
        'No se ha podido cargar el catálogo de prefijos. Recarga la página para reintentar.';
    } finally {
      finishStartup();
    }
  })();
  // Tabs, ayuda del prefijo y cierre de leyenda.
  (function initUI() {
    const tabCp = document.getElementById('tab-cp');
    const tabAddress = document.getElementById('tab-address');
    const panelCp = document.getElementById('panel-cp');
    const panelAddress = document.getElementById('panel-address');
    const controls = document.getElementById('viewer-controls');
    const mobile = window.matchMedia('(max-width: 600px)');
    const syncControls = () => { controls.open = !mobile.matches; };
    syncControls();
    mobile.addEventListener('change', syncControls);
    controls.addEventListener('toggle', () => map.invalidateSize({ pan: false }));
    const legendTrigger = legend.querySelector('summary');
    legend.addEventListener('toggle', () => {
      if (legend.open) {
        codeBrowser.open = false;
        if (mobile.matches) controls.open = false;
        layersControl.collapse();
        positionLegend();
      }
    });
    document.getElementById('legend-close').addEventListener('click', () => {
      legend.open = false;
      legendTrigger.focus();
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && legend.open) {
        legend.open = false;
        legendTrigger.focus();
      }
    });

    function switchTab(target) {
      const isCp = target === 'cp';
      tabCp.classList.toggle('active', isCp);
      tabAddress.classList.toggle('active', !isCp);
      tabCp.setAttribute('aria-selected', isCp);
      tabAddress.setAttribute('aria-selected', !isCp);
      tabCp.tabIndex = isCp ? 0 : -1;
      tabAddress.tabIndex = isCp ? -1 : 0;
      panelCp.classList.toggle('active', isCp);
      panelAddress.classList.toggle('active', !isCp);
      panelCp.hidden = !isCp;
      panelAddress.hidden = isCp;
    }

    tabCp?.addEventListener('click', () => switchTab('cp'));
    tabAddress?.addEventListener('click', () => switchTab('address'));

    // Teclado en tabs
    [tabCp, tabAddress].forEach(tab => {
      tab?.addEventListener('keydown', e => {
        let target;
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          target = tab === tabCp ? tabAddress : tabCp;
        } else if (e.key === 'Home') {
          target = tabCp;
        } else if (e.key === 'End') {
          target = tabAddress;
        } else {
          return;
        }
        e.preventDefault();
        switchTab(target === tabCp ? 'cp' : 'address');
        target.focus();
      });
    });

    // Botones de ayuda del prefijo y de la búsqueda por dirección.
    document.querySelectorAll('.help-toggle').forEach(button => {
      const text = document.getElementById(button.getAttribute('aria-controls'));
      button.addEventListener('click', () => {
        const open = text.hidden;
        text.hidden = !open;
        button.setAttribute('aria-expanded', open);
      });
    });

    // Cerrar leyenda al hacer clic fuera
    document.addEventListener('click', e => {
      if (legend?.open && !legend.contains(e.target)) {
        legend.open = false;
      }
    }, true);
  })();
})();
