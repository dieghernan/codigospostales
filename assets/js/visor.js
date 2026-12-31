(() => {
  const container = document.getElementById('postal-map');
  if (!container) return;

  const status = document.getElementById('map-status');
  const select = document.getElementById('postal-prefix');
  const loading = document.getElementById('map-loading');
  const pendingLoads = new Map();
  const codeBrowser = document.querySelector('.postal-code-browser');
  const legend = document.querySelector('.postal-legend');
  const legendPanel = legend.querySelector('.postal-legend-content');
  const mobile = window.matchMedia('(width < 768px)');
  const mobileTools = document.getElementById('postal-mobile-tools');
  let activeTool;

  function positionMapPanels() {
    const bounds = container.getBoundingClientRect();
    if (mobile.matches) {
      const viewport = window.visualViewport;
      const offset = viewport ? Math.max(0, bounds.bottom - viewport.offsetTop - viewport.height) : 0;
      mobileTools.style.setProperty('--postal-keyboard-offset', `${offset}px`);
      return;
    }
    const attribution = container.querySelector('.leaflet-control-attribution');
    const footerHeight = attribution?.getBoundingClientRect().height || 0;
    if (codeBrowser.open) positionCodeBrowser();
    const top = Math.max(10, bounds.top + 10);
    legendPanel.style.setProperty('--legend-top', `${top}px`);
    // The panel is as tall as its content, and never runs past the map's bottom edge.
    legendPanel.style.setProperty('--legend-max-height', `${Math.max(120, bounds.bottom - footerHeight - 10 - top)}px`);
    legendPanel.style.setProperty('--legend-right', `${Math.max(10, window.innerWidth - bounds.right + 64)}px`);
    legendPanel.style.setProperty('--legend-width', `${Math.min(320, Math.max(0, bounds.width - 74))}px`);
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

  // Like Leaflet-providersESP's viewer: reload the initial page, without the shared view.
  document.getElementById('reset-map').addEventListener('click', () => {
    // Prevent browsers from restoring edited form values during reload.
    for (const input of document.querySelectorAll('input')) {
      input.value = input.defaultValue;
      input.checked = input.defaultChecked;
    }
    select.selectedIndex = -1;
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    window.location.reload();
  });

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

  // Highlights fill at 5/3 of the areas' opacity, as the opacity slider keeps them.
  const selectedStyle = {
    color: '#242424', weight: 4, dashArray: null, fillColor: '#ffc017', fillOpacity: 0.2 * 5 / 3
  };
  const hoverStyle = {
    color: '#142c3d', weight: 3, fillColor: '#58a879', fillOpacity: 0.2 * 5 / 3
  };
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const motionOptions = () => reducedMotion.matches ? { animate: false } : {};
  const styleAnimations = new WeakMap();
  const hoveredAreas = new WeakSet();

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
    // Below its minimum zoom a layer requests nothing, so it has nothing to report.
    const active = [...rasterStates].filter(([layer]) =>
      map.hasLayer(layer) && map.getZoom() >= (layer.options.minZoom || 0));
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
  map.on('zoomend', renderBackgroundStatus);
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
      weight: 1,
      dashArray: '3, 3',
      fillColor: '#2e8b57',
      // A light fill keeps streets and labels readable at city scale.
      fillOpacity: 0.2
    },

    onEachFeature(feature, layer) {
      layer.on('remove', () => stopStyleAnimation(layer));
      const label = document.createElement('strong');
      label.textContent = `Código postal ${feature.properties.COD_POSTAL}`;
      layer.bindPopup(label);

      layer.on({
        click() {
          selectCode(feature.properties.COD_POSTAL, false);
          // A tap on the map names the area it hit. Codes chosen from the list or
          // typed in the search are already known, so they open no popup.
          layer.openPopup();
        },
        mouseover(event) {
          const polygon = event.target;
          hoveredAreas.add(polygon);

          transitionStyle(polygon, feature.properties.COD_POSTAL === selectedCode
            ? selectedStyle : hoverStyle);

          polygon.bringToFront();
        },

        mouseout(event) {
          hoveredAreas.delete(event.target);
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
  const layerOptions = layersPanel.querySelector('.leaflet-control-layers-list');
  layerOptions.id = 'postal-layer-options';
  layerOptions.append(document.getElementById('postal-opacity-control').content.cloneNode(true));
  const opacity = layerOptions.querySelector('#postal-fill-opacity');
  const opacityLabel = layerOptions.querySelector('output');
  opacity.addEventListener('input', () => {
    const fillOpacity = opacity.valueAsNumber / 100;
    postal.options.style.fillOpacity = fillOpacity;
    const highlightOpacity = Math.min(1, fillOpacity * 5 / 3);
    selectedStyle.fillOpacity = highlightOpacity;
    hoverStyle.fillOpacity = highlightOpacity;
    opacityLabel.value = `${opacity.value} %`;
    opacity.setAttribute('aria-valuetext', opacityLabel.value);
    postal.eachLayer(layer => {
      stopStyleAnimation(layer);
      if (layer.feature.properties.COD_POSTAL === selectedCode) {
        layer.setStyle(selectedStyle);
      } else {
        layer.setStyle(hoveredAreas.has(layer) ? hoverStyle : postal.options.style);
      }
    });
  });
  postal.on('add remove', () => { opacity.disabled = !map.hasLayer(postal); });
  layersLink.setAttribute('aria-controls', 'postal-layer-options');
  layersLink.setAttribute('aria-expanded', 'false');
  // Keep the native layer list open until the user dismisses it or opens another panel.
  L.DomEvent.off(layersPanel, 'mouseenter mouseleave');
  map.off('click', layersControl.collapse, layersControl);

  // Title and close button, as in Leaflet-providersESP's layer control.
  const layersHeader = document.createElement('div');
  layersHeader.className = 'layers-header';
  const layersTitle = document.createElement('h2');
  layersTitle.id = 'postal-layer-title';
  layersTitle.textContent = 'Capas del mapa';
  const foldLayers = document.createElement('button');
  foldLayers.type = 'button';
  foldLayers.className = 'layers-close';
  foldLayers.setAttribute('aria-label', 'Cerrar capas');
  foldLayers.title = 'Cerrar capas';
  foldLayers.textContent = '×';
  layersHeader.append(layersTitle, foldLayers);
  layersPanel.prepend(layersHeader);
  layerOptions.setAttribute('aria-labelledby', layersTitle.id);
  function closeLayers() {
    layersControl.collapse();
    layersLink.focus();
  }
  foldLayers.addEventListener('click', closeLayers);
  new MutationObserver(() => {
    const expanded = layersPanel.classList.contains('leaflet-control-layers-expanded');
    layersLink.setAttribute('aria-expanded', String(expanded));
    if (expanded) legend.open = false;
  }).observe(layersPanel, { attributes: true, attributeFilter: ['class'] });
  layersLink.addEventListener('keydown', event => {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      layersControl.expand();
      foldLayers.focus();
    }
  });
  layersLink.addEventListener('click', () => foldLayers.focus());
  layersPanel.addEventListener('keydown', event => {
    if (event.key === 'Escape' && layersPanel.classList.contains('leaflet-control-layers-expanded')) {
      event.preventDefault();
      closeLayers();
    }
  });
  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(() => {
      map.invalidateSize({ pan: false, debounceMoveend: true });
      positionMapPanels();
    });
    observer.observe(container);
    const attribution = container.querySelector('.leaflet-control-attribution');
    if (attribution) observer.observe(attribution);
  }
  window.addEventListener('resize', positionMapPanels);
  window.visualViewport?.addEventListener('resize', positionMapPanels);
  window.visualViewport?.addEventListener('scroll', positionMapPanels);

  L.control.scale({ imperial: false }).addTo(map);

  // On phones the credits fold into one line, and a button unfolds them.
  const credits = map.attributionControl.getContainer();
  credits.id = 'postal-credits';
  const creditsToggle = document.createElement('button');
  creditsToggle.type = 'button';
  creditsToggle.className = 'postal-credits-toggle';
  creditsToggle.setAttribute('aria-controls', credits.id);
  creditsToggle.innerHTML = '<i class="bi bi-chevron-up" aria-hidden="true"></i>';
  function setCredits(open) {
    credits.classList.toggle('is-open', open);
    creditsToggle.setAttribute('aria-expanded', String(open));
    const label = open ? 'Ocultar créditos del mapa' : 'Mostrar créditos del mapa';
    creditsToggle.setAttribute('aria-label', label);
    creditsToggle.title = label;
    positionMapPanels();
  }
  credits.addEventListener('focusin', () => setCredits(true));
  creditsToggle.addEventListener('click', () => setCredits(!credits.classList.contains('is-open')));
  L.DomEvent.disableClickPropagation(creditsToggle);
  credits.after(creditsToggle);
  setCredits(false);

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
      selectedCode = undefined;
      availableCodes = [...new Set(data.features.map(feature => feature.properties.COD_POSTAL))].sort();
      renderedFilter = undefined;
      codeList.replaceChildren();
      if (codeBrowser.open || (mobileTools.open && activeTool?.dataset.postalTool === 'explore')) {
        renderCodeList();
      }
      document.getElementById('postal-code-status').textContent = '';

      if (fit) {
        map.fitBounds(postal.getBounds(), {
          padding: [16, 16],
          ...motionOptions(),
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
    // On phones the sheet would cover the new prefix's areas, so it closes, as it does after picking a code.
    if (mobileTools.open && activeTool?.dataset.postalTool === 'explore') mobileTools.close();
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

  function selectCode(code, fit = true, announce = true) {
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
    if (fit) map.fitBounds(match.getBounds(), { ...motionOptions(), padding: [24, 24], maxZoom: 16 });
    if (announce) {
      document.getElementById('postal-code-status').textContent =
        `CP ${code}: área estimada seleccionada.`;
    }
    for (const button of codeList.querySelectorAll('button')) {
      if (button.textContent === code) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    }
    saveView();
    return true;
  }

  let codeSearch = 0;
  const codeFilter = document.getElementById('code-filter');
  const codeList = document.getElementById('code-list');
  function positionCodeBrowser() {
    if (mobile.matches) return;
    const top = document.querySelector('.postal-map-actions').getBoundingClientRect().bottom;
    const bottom = container.querySelector('.leaflet-control-attribution').getBoundingClientRect().top;
    codeBrowser.style.setProperty('--code-list-height', `${Math.max(80, bottom - top - 10)}px`);
  }
  let availableCodes = [];
  let renderedFilter;
  const exclusiveDetails = 'name' in codeBrowser;
  codeBrowser.addEventListener('toggle', () => {
    if (codeBrowser.open) {
      if (!exclusiveDetails) legend.open = false;
      renderCodeList();
      layersControl.collapse();
      positionCodeBrowser();
    }
  });
  // Each code is a button: one tap selects it, with no separate confirm step.
  function renderCodeList() {
    const filter = codeFilter.value.trim();
    if (filter === renderedFilter) return;
    renderedFilter = filter;
    const codes = availableCodes.filter(code => code.startsWith(filter));
    codeList.replaceChildren(...codes.map(code => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn-outline theme-secondary btn-sm w-100';
      button.textContent = code;
      if (code === selectedCode) button.setAttribute('aria-current', 'true');
      item.append(button);
      return item;
    }));
    document.getElementById('code-list-status').textContent = codes.length === 1
      ? '1 CP disponible.'
      : `${codes.length} CP disponibles.`;
  }
  function chooseCode(code) {
    resetAddressSearch();
    ++codeSearch;
    selectCode(code);
    if (activeTool?.dataset.postalTool === 'explore') {
      mobileTools.close();
    } else {
      codeBrowser.open = false;
      codeBrowser.querySelector('summary').focus();
    }
  }
  codeFilter.addEventListener('input', renderCodeList);
  codeList.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (button) chooseCode(button.textContent);
  });
  // Enter in the filter selects the first code that matches.
  document.getElementById('browse-codes').addEventListener('submit', event => {
    event.preventDefault();
    const first = codeList.querySelector('button');
    if (first) chooseCode(first.textContent);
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

  // A five-digit query in the search field: load its prefix and select it.
  async function findCode(code, signal) {
    cancelGeolocation();
    const search = ++codeSearch;
    if (select.disabled) return 'Espera a que cargue el catálogo de prefijos.';
    const prefix = code.slice(0, 2);
    if (![...select.options].some(option => option.value === prefix)) {
      return `El prefijo ${prefix} no está disponible en el visor.`;
    }
    if (loadedPrefix !== prefix) {
      select.value = prefix;
      // The code's own area is fitted below, so skip fitting the whole prefix.
      const loaded = await loadPrefix({ fit: false, signal });
      if (search !== codeSearch || signal.aborted) return '';
      if (!loaded) return 'No se ha completado la búsqueda. Vuelve a intentarlo.';
    }
    return selectCode(code, true, false)
      ? `CP ${code}: área estimada seleccionada.`
      : `El CP ${code} no está en las áreas publicadas. Esto no implica que no exista.`;
  }

  // Sharing opens a card under its button, outside the toolbar's flow. When
  // the copy works the card only confirms it and closes itself; the link
  // field appears only when the link has to be copied by hand.
  const sharePanel = document.getElementById('share-panel');
  const shareButton = document.getElementById('share-view');
  let shareTimer;
  const shareIcon = shareButton.querySelector('.bi');
  // Like chulapa2's copy buttons, the icon turns into a check while the copy is confirmed.
  function markCopied(copied) {
    shareIcon.classList.toggle('bi-link-45deg', !copied);
    shareIcon.classList.toggle('bi-check-lg', copied);
  }
  function closeShare(restoreFocus = true) {
    window.clearTimeout(shareTimer);
    markCopied(false);
    const hadFocus = sharePanel.contains(document.activeElement);
    sharePanel.hidden = true;
    document.getElementById('share-url').hidden = true;
    document.getElementById('share-status').textContent = '';
    if (restoreFocus || hadFocus) shareButton.focus();
  }
  function placeShare() {
    const strip = document.querySelector('.postal-map-actions').getBoundingClientRect();
    const button = shareButton.getBoundingClientRect();
    sharePanel.style.setProperty('--share-right', `${Math.max(0, strip.right - button.right)}px`);
  }
  document.getElementById('share-close').addEventListener('click', () => closeShare());
  document.addEventListener('click', event => {
    if (!sharePanel.hidden && !sharePanel.contains(event.target) && !shareButton.contains(event.target)) {
      closeShare(false);
    }
  }, true);
  sharePanel.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeShare();
    }
  });
  shareButton.addEventListener('click', async () => {
    const shareStatus = document.getElementById('share-status');
    const field = document.getElementById('share-url');
    window.clearTimeout(shareTimer);
    markCopied(false);
    field.value = loadedPrefix ? viewUrl() : window.location.href;
    field.hidden = true;
    shareStatus.textContent = '';
    placeShare();
    sharePanel.hidden = false;
    try {
      await navigator.clipboard.writeText(field.value);
      if (sharePanel.hidden) return;
      shareStatus.textContent = 'Enlace copiado. No incluye direcciones buscadas.';
      markCopied(true);
      shareTimer = window.setTimeout(() => closeShare(false), 4000);
    } catch {
      if (sharePanel.hidden) return;
      field.hidden = false;
      field.focus();
      field.select();
      shareStatus.textContent = 'Copia el enlace del campo para compartir esta vista.';
    }
  });

  function removeUserMarker() {
    userMarker?.remove();
    userMarker = undefined;
    userCenter = undefined;
  }

  function cancelGeolocation() {
    geolocationRequest?.abort();
    removeUserMarker();
  }

  function resetAddressSearch() {
    cancelGeolocation();
    addressSearch.reset();
  }

  const addressSearch = window.addAddressSearch(map, {
    launcher: document.getElementById('address-open'),
    beginLoading,
    onOpen() {
      activeTool = undefined;
      if (mobileTools.open) mobileTools.close();
      codeBrowser.open = false;
      legend.open = false;
      layersControl.collapse();
    },
    beforeSearch() {
      cancelGeolocation();
      ++codeSearch;
    },
    onCode: findCode,
    async onLocate(candidate, location, signal) {
      const code = String(location.postalCode || candidate.postalCode || '');
      const province = String(location.provinceCode || candidate.provinceCode || '');
      const prefix = /^\d{5}$/.test(code) ? code.slice(0, 2)
        : (/^\d{2}$/.test(province) ? province : null);

      let loaded = true;
      if (prefix && (loadedPrefix !== prefix || status.dataset.state === 'loading')) {
        const available = !select.disabled && [...select.options].some(option => option.value === prefix);
        if (available) {
          select.value = prefix;
          loaded = await loadPrefix({ fit: false, signal });
        } else {
          loaded = false;
        }
      }

      let note = '';
      if (!prefix || !loaded) {
        note = ' No se han cargado las áreas postales de esta dirección; comprueba el selector de prefijo.';
      } else if (!/^\d{5}$/.test(code)) {
        note = ` CartoCiudad no devuelve un código postal; se muestran como referencia los polígonos del prefijo ${prefix}, a partir de la provincia.`;
      }
      return { label: candidate.address + (code ? ` · CP ${code} (CartoCiudad)` : ''), note };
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
        map.setView([Number(saved.get('lat')), Number(saved.get('lng'))], Number(saved.get('zoom')), motionOptions());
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
  (function initUI() {
    const toolbar = document.querySelector('.postal-tool-bar');
    const toolButtons = [...toolbar.querySelectorAll('[data-postal-tool]')];
    const closeTool = mobileTools.querySelector('.sheet-close');
    const panels = Object.fromEntries([...mobileTools.querySelectorAll('[data-postal-panel]')]
      .map(panel => [panel.dataset.postalPanel, panel]));
    const movable = [
      [panels.explore, document.querySelector('.postal-map-controls')],
      [panels.explore, document.getElementById('reset-map')],
      [panels.explore, document.getElementById('browse-codes')],
      [panels.info, legendPanel]
    ].map(([panel, element]) => {
      const position = document.createComment('');
      element.before(position);
      return { panel, element, position };
    });

    function syncTools() {
      addressSearch.collapse();
      if (mobileTools.open) mobileTools.close();
      activeTool = undefined;
      toolbar.hidden = !mobile.matches;
      addressSearch.sync();
      if (mobile.matches) layersControl.collapse();
      else layersControl.expand();
      legend.open = false;
      codeBrowser.open = false;
      for (const { panel, element, position } of movable) {
        if (mobile.matches) panel.append(element);
        else position.after(element);
      }
      map.invalidateSize({ pan: false });
      positionMapPanels();
    }

    toolbar.addEventListener('click', event => {
      const button = event.target.closest('[data-postal-tool]');
      if (!button) return;
      if (mobileTools.open && activeTool === button) {
        mobileTools.close();
        return;
      }
      layersControl.collapse();
      activeTool = button;
      if (button.dataset.postalTool === 'explore') renderCodeList();
      for (const tool of toolButtons) {
        tool.setAttribute('aria-expanded', String(tool === button));
      }
      for (const [tool, panel] of Object.entries(panels)) {
        panel.hidden = tool !== button.dataset.postalTool;
      }
      document.getElementById('postal-tools-title').textContent = button.textContent.trim();
      if (!mobileTools.open) mobileTools.show();
      mobileTools.scrollTop = 0;
      closeTool.focus();
    });
    closeTool.addEventListener('click', () => mobileTools.close());
    mobileTools.addEventListener('close', () => {
      if (mobileTools.open) return;
      for (const button of toolButtons) button.setAttribute('aria-expanded', 'false');
      if (mobile.matches) activeTool?.focus();
      activeTool = undefined;
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !event.defaultPrevented && mobileTools.open) {
        event.preventDefault();
        mobileTools.close();
      }
    });
    mobile.addEventListener('change', syncTools);
    syncTools();
    const legendTrigger = legend.querySelector('summary');
    legend.addEventListener('toggle', () => {
      if (legend.open) {
        if (!exclusiveDetails) codeBrowser.open = false;
        layersControl.collapse();
        positionMapPanels();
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

    // Cerrar leyenda al hacer clic fuera
    document.addEventListener('click', e => {
      if (legend?.open && !legend.contains(e.target)) {
        legend.open = false;
      }
    }, true);
  })();
})();
